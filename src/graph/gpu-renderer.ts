import {GpuRings} from './gpu-rings';
import {GpuCurves} from './gpu-curves';
import { Container, Graphics, Sprite, Texture, TextureSource, CanvasSource, TextureStyle, WebGLRenderer } from 'pixi.js';
import { measureText, labelSize } from './footprint';
import { nodeShape, iconSprite, iconLegible } from './sprites';
import type { Camera } from './model';
export interface GpuEdge {
    id: string;
    ax: number;
    ay: number;
    cx: number;
    cy: number;
    bx: number;
    by: number;
    width: number;
    color: string;
    alpha: number;
}
export interface GpuLabel {
    line?: number;
    titleLines?: number;
    caption?: boolean;
    text: string;
    x: number;
    y: number;
    size: number;
    color: string;
    background?: string;
    alpha: number;
}
export interface GpuRing {
    radius: number;
    color: string;
    width: number;
    alpha: number;
    dashed: boolean;
}
export interface GpuDot {
    id: string;
    x: number;
    y: number;
    radius: number;
    color: string;
    alpha: number;
}
export interface GpuEdgeLabel extends GpuLabel {
    id: string;
}
export interface GpuNode {
    id: string;
    x: number;
    y: number;
    radius: number;
    shape: string;
    style: string;
    color: string;
    ink: string;
    strokeWidth: number;
    soft: boolean;
    icon: string;
    iconSize: number;
    iconVisible: boolean;
    iconEligible?: boolean;
    forceIcon?: boolean;
    pinned: boolean;
    pinVisible: boolean;
    pinColor: string;
    pinFill: string;
    bodyAlpha: number;
    alpha: number;
    labels: GpuLabel[];
    rings: GpuRing[];
}
interface LabelEntry {
    sprite: Sprite;
    texture: Texture;
    signature: string;
    bytes: number;
}
interface NodeEntry {
    root: Container;
    parts: Container[];
    body: Sprite;
    bodyKey: string;
    pin: Graphics;
    icon: Sprite;
    iconKey: string;
    signature: string;
    labels: LabelEntry[];
    labelLayer: Container;
    usedAt: number;
    node?: GpuNode;
}
interface IconEntry {
    texture: Texture;
    refs: number;
    bytes: number;
}
const RASTER_SCALE = 4, BASE_FONT = 13;
/** Camera changes transform retained parts; text rasterization and body geometry never depend on zoom. */
export class GpuMapRenderer {
    constructor(private onchange: () => void = () => { }) { }
    private renderer = new WebGLRenderer();
    private stage = new Container();
    private world = new Container({isRenderGroup: true});
    private curves = new GpuCurves();
    private ringBatch = new GpuRings();
    private field = new Container();
    private nodeLayers = Array.from({length: 4}, () => new Container({isRenderGroup: true}));
    private dotLayer = new Container();
    private edgeLabelLayer = new Container();
    private dotTexture?: Texture;
    private dotsCache = new Map<string, {
        sprite: Sprite;
        usedAt: number;
        color: string;
    }>();
    private edgeLabelCache = new Map<string, {
        labels: LabelEntry[];
        labelLayer: Container;
        usedAt: number;
    }>();
    private bodies = new Map<string, {texture: Texture; refs: number; bytes: number; size: number}>();
    private icons = new Map<string, IconEntry>();
    private nodes = new Map<string, NodeEntry>();
    private width = 0;
    private height = 0;
    private resolution = 0;
    private textureBytes = 0;
    private frame = 0;
    private textureBuilds = 0;
    private readonly cacheBytes = 64 * 1024 * 1024;
    private readonly cacheNodes = 2048;
    /** Sources destroyed this frame stay unbound until the next one: a retired
     *  texture may still sit in the batcher's element list of the current render. */
    private retired: TextureSource[] = [];
    private lost = false;
    private onlost = (event: Event) => { event.preventDefault(); this.lost = true; this.onchange(); };
    private onrestored = () => { this.lost = false; this.invalidate(); this.onchange(); };
    static async create(onchange: () => void = () => { }) {
        const value = new GpuMapRenderer(onchange);
        try {
            await value.renderer.init({ width: 1, height: 1, // High-density canvases already supersample the field. Avoid an additional
            // multisampled framebuffer on phones (up to four extra color samples).
            antialias: devicePixelRatio < 1.5, backgroundAlpha: 0, clearBeforeRender: true, autoDensity: false, failIfMajorPerformanceCaveat: false });
            const gl = value.renderer.gl, info = gl.getExtension('WEBGL_debug_renderer_info');
            const device = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
            if (/swiftshader|llvmpipe|softpipe|software|microsoft basic render/i.test(device))
                throw Error('Hardware WebGL unavailable');
            value.canvas.dataset.device = device;
            value.canvas.dataset.antialias = String(gl.getContextAttributes()?.antialias);
            value.stage.eventMode = 'none';
            for (const layer of value.nodeLayers) layer.sortableChildren = true;
            value.field.addChild(...value.nodeLayers);
            value.stage.addChild(value.world);
            value.world.addChild(value.dotLayer, value.curves.mesh, value.ringBatch.mesh, value.field, value.edgeLabelLayer);
            value.prepareDot();
            value.canvas.addEventListener('webglcontextlost', value.onlost);
            value.canvas.addEventListener('webglcontextrestored', value.onrestored);
            return value;
        }
        catch (error) {
            try {
                value.renderer.destroy();
            }
            catch { }
            throw error;
        }
    }
    get canvas() { return this.renderer.canvas as HTMLCanvasElement; }
    get available() { return !this.lost; }
    invalidate() {
        for (const entry of this.edgeLabelCache.values())
            for (const label of entry.labels)
                label.signature = '';
        for (const n of this.nodes.values()) {
            n.signature = '';
            for (const label of n.labels)
                label.signature = '';
        }
    }
    private built() { this.textureBuilds++; this.canvas.dataset.textureBuilds = String(this.textureBuilds); }
    private entry() {
        const parts = this.nodeLayers.map(layer => { const part = new Container(); layer.addChild(part); return part; });
        const [root, iconRoot, pinRoot, labelLayer] = parts;
        const body = new Sprite(); body.anchor.set(.5);
        const pin = new Graphics(), icon = new Sprite();
        icon.anchor.set(.5);
        pin.context.batchMode = 'batch';
        root.addChild(body); iconRoot.addChild(icon); pinRoot.addChild(pin);
        return {root, parts, body, bodyKey: '', pin, icon, labelLayer, iconKey: '', signature: '', labels: [], usedAt: 0} as NodeEntry;
    }
    private releaseBody(key: string) {
        const entry = this.bodies.get(key);
        if (entry && !--entry.refs) { this.retire(entry.texture); this.textureBytes -= entry.bytes; this.bodies.delete(key); }
    }
    private bodyTexture(n: GpuNode) {
        const key = [n.radius,n.shape,n.style,n.color,n.ink,n.strokeWidth,n.soft].join('|');
        let entry = this.bodies.get(key);
        if (!entry) {
            // Rasterize once in local coordinates. Zoom only samples the texture;
            // mipmaps preserve subpixel outlines without multisampling the viewport.
            const size = Math.ceil(n.radius * (n.shape === 'diamond' ? 2.4 : 2) + n.strokeWidth + 4);
            const canvas = document.createElement('canvas'); canvas.width = canvas.height = Math.ceil(size * 3);
            const ctx = canvas.getContext('2d')!; ctx.scale(canvas.width / size, canvas.height / size); ctx.translate(size/2,size/2);
            if (n.soft) { const g=ctx.createRadialGradient(-n.radius*.3,-n.radius*.4,0,0,0,n.radius*1.5);g.addColorStop(0,n.color+'30');g.addColorStop(1,n.color+'08');ctx.fillStyle=g; }
            else ctx.fillStyle=n.color+'18';
            const path=nodeShape(n.shape,n.radius).path;ctx.fill(path);ctx.strokeStyle=n.ink;ctx.lineWidth=n.strokeWidth;if(n.style==='dashed')ctx.setLineDash([5,4]);ctx.stroke(path);
            // A private source keeps destroy cycles out of Pixi's shared Texture.from
            // cache: re-rasterizing the same body after eviction must never meet the
            // destroyed source again (it crashed zoom-out with a null style).
            // Mipmaps stay off: an ungenerated pyramid samples as fully transparent.
            const texture=new Texture({source:new CanvasSource({resource:canvas,autoGenerateMipmaps:false,mipmapFilter:"nearest"})});
            texture.source.style.addressMode='clamp-to-edge';
            texture.source.style.scaleMode='linear';
            entry={texture,refs:0,bytes:Math.ceil(canvas.width*canvas.height*4*4/3),size};this.bodies.set(key,entry);this.textureBytes+=entry.bytes;this.built();
        }
        entry.refs++;return {key,...entry};
    }
    /** Destroying a texture immediately leaves its source null while the batcher
     *  may still hold the texture in the current frame's element list. Retirement
     *  frees the GPU memory on the next paint instead — same budget, no crash. */
    private retire(texture: Texture) {
        const source = texture.source;
        if (source) {
            // Pixi nulls the style on source destroy; any late bind of a batched
            // sprite then crashes the whole pipeline on style.addressModeU.
            const original=source.destroy.bind(source);
            source.destroy=()=>{original();try{source.style=new TextureStyle();}catch{/* A fully dead source is never rebound. */}};
            this.retired.push(source);
        }
        texture.destroy();
    }
    private releaseIcon(key: string) {
        const known = this.icons.get(key);
        if (known && !--known.refs) {
            this.retire(known.texture);
            this.icons.delete(key);
            this.textureBytes -= known.bytes;
        }
    }
    private icon(n: GpuNode) {
        const key = [n.icon, n.ink, n.iconSize].join('|');
        let known = this.icons.get(key);
        if (!known) {
            const source = iconSprite(n.icon, n.ink, n.iconSize);
            const texture = new Texture({source: new CanvasSource({resource: source})});
            known = { texture, refs: 0, bytes: source.width * source.height * 4 };
            this.icons.set(key, known);
            this.textureBytes += known.bytes;
            this.built();
        }
        known.refs++;
        return { key, texture: known.texture };
    }
    private remove(node: NodeEntry) {
        this.textureBytes -= node.labels.reduce((sum, l) => sum + l.bytes, 0);
        node.body.destroy();
        node.pin.destroy();
        for (const part of node.parts) part.destroy({ children: true });
        this.releaseBody(node.bodyKey);
        this.releaseIcon(node.iconKey);
        for (const label of node.labels)
            this.retire(label.texture);
    }
    private body(entry: NodeEntry, n: GpuNode) {
        const signature = [n.radius, n.shape, n.style, n.color, n.ink, n.strokeWidth, n.pinned, n.pinColor, n.pinFill].join('|');
        let changed = false;
        if (entry.signature !== signature) {
            entry.signature = signature;
            entry.pin.clear();
            if (n.pinned) {
                entry.pin.moveTo(-5, -8).lineTo(5, -8).lineTo(3, -1).quadraticCurveTo(7, 1, 7, 4).lineTo(-7, 4).quadraticCurveTo(-7, 1, -3, -1).closePath().fill({ color: n.pinFill }).stroke({ color: n.pinColor, width: 1.8, join: 'round', cap: 'round' });
                entry.pin.moveTo(0, 4).lineTo(0, 12).stroke({ color: n.pinColor, width: 1.8, cap: 'round' });
            }
            entry.pin.position.set(n.radius - 2, -n.radius - 3);
            entry.pin.scale.set(.85);
            entry.pin.rotation = .55;
            changed = true;
        }
        const bodyKey=[n.radius,n.shape,n.style,n.color,n.ink,n.strokeWidth,n.soft].join('|');
        if(entry.bodyKey!==bodyKey){const next=this.bodyTexture(n),old=entry.bodyKey;entry.body.texture=next.texture;entry.body.width=entry.body.height=next.size;entry.bodyKey=next.key;this.releaseBody(old);changed=true;}
        const iconKey = [n.icon, n.ink, n.iconSize].join('|');
        if (entry.iconKey !== iconKey) {
            const icon = this.icon(n), old = entry.iconKey;
            entry.icon.texture = icon.texture;
            entry.iconKey = icon.key;
            this.releaseIcon(old);
            entry.icon.scale.set(n.iconSize * 2 / icon.texture.width);
            changed = true;
        }
        if (entry.icon.visible !== n.iconVisible || entry.pin.visible !== n.pinVisible || entry.body.alpha !== n.bodyAlpha)
            changed = true;
        entry.icon.visible = n.iconVisible;
        entry.pin.visible = n.pinVisible;
        entry.body.alpha = entry.icon.alpha = entry.pin.alpha = n.bodyAlpha;
        return changed;
    }
    private labels(entry: Pick<NodeEntry, 'labels' | 'labelLayer'>, labels: GpuLabel[]) {
        let changed = false;
        for (let i = 0; i < labels.length; i++) {
            const label = labels[i], signature = [label.text, label.color, label.background || ''].join('\0');
            let cached = entry.labels[i];
            if (!cached || cached.signature !== signature) {
                const padding = label.background ? 3 : 0, width = measureText(label.text, BASE_FONT) + padding * 2, height = BASE_FONT + 3, canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.ceil(width * RASTER_SCALE));
                canvas.height = Math.ceil(height * RASTER_SCALE);
                const ctx = canvas.getContext('2d')!;
                ctx.scale(RASTER_SCALE, RASTER_SCALE);
                if (label.background) {
                    ctx.fillStyle = label.background;
                    ctx.fillRect(0, 0, width, height);
                }
                ctx.font = BASE_FONT + 'px system-ui';
                ctx.textBaseline = 'top';
                ctx.textAlign = 'center';
                ctx.fillStyle = label.color;
                ctx.fillText(label.text, width / 2, 0);
                const texture = new Texture({source: new CanvasSource({resource: canvas})}), bytes = canvas.width * canvas.height * 4;
                if (cached) {
                    this.textureBytes -= cached.bytes;
                    const old = cached.texture;
                    cached.sprite.texture = texture;
                    cached.texture = texture;
                    this.retire(old);
                    cached.bytes = bytes;
                    cached.signature = signature;
                }
                else {
                    const sprite = new Sprite(texture);
                    sprite.anchor.set(.5, 0);
                    entry.labelLayer.addChild(sprite);
                    cached = { sprite, texture, signature, bytes };
                    entry.labels.push(cached);
                }
                this.textureBytes += bytes;
                this.built();
                changed = true;
            }
            const scale = label.size / BASE_FONT / RASTER_SCALE;
            if (!cached.sprite.visible) {
                cached.sprite.visible = true;
                changed = true;
            }
            if (cached.sprite.x !== label.x || cached.sprite.y !== label.y || cached.sprite.scale.x !== scale || cached.sprite.alpha !== label.alpha)
                changed = true;
            cached.sprite.position.set(label.x, label.y);
            cached.sprite.scale.set(scale);
            cached.sprite.alpha = label.alpha;
        }
        for (let i = labels.length; i < entry.labels.length; i++)
            if (entry.labels[i].sprite.visible) {
                entry.labels[i].sprite.visible = false;
                changed = true;
            }
        return changed;
    }
    private prepareDot() { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64; const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(32, 32, 32, 0, Math.PI * 2); ctx.fill(); this.dotTexture = new Texture({source: new CanvasSource({resource: canvas})}); this.textureBytes += 64 * 64 * 4; this.built(); }
    private drawDots(dots: GpuDot[], frame: number) {
        let changed = false;
        const seen = new Set<string>();
        for (const dot of dots) {
            seen.add(dot.id);
            let entry = this.dotsCache.get(dot.id);
            if (!entry) {
                const sprite = new Sprite(this.dotTexture!);
                sprite.anchor.set(.5);
                this.dotLayer.addChild(sprite);
                entry = { sprite, usedAt: frame, color: '' };
                this.dotsCache.set(dot.id, entry);
                changed = true;
            }
            const scale = dot.radius / 32, s = entry.sprite;
            if (!s.visible || s.x !== dot.x || s.y !== dot.y || s.scale.x !== scale || s.alpha !== dot.alpha || entry.color !== dot.color)
                changed = true;
            s.visible = true;
            s.position.set(dot.x, dot.y);
            s.scale.set(scale);
            s.alpha = dot.alpha;
            if (entry.color !== dot.color) {
                s.tint = dot.color;
                entry.color = dot.color;
            }
            entry.usedAt = frame;
        }
        for (const [id, entry] of this.dotsCache)
            if (!seen.has(id) && entry.sprite.visible) {
                entry.sprite.visible = false;
                changed = true;
            }
        if (this.dotsCache.size > 4096)
            for (const [id, entry] of [...this.dotsCache].filter(([id]) => !seen.has(id)).sort((a, b) => a[1].usedAt - b[1].usedAt)) {
                if (this.dotsCache.size <= 4096)
                    break;
                entry.sprite.destroy();
                this.dotsCache.delete(id);
            }
        return changed;
    }
    private drawEdgeLabels(labels: GpuEdgeLabel[], frame: number) {
        let changed = false;
        const seen = new Set<string>();
        for (const label of labels) {
            seen.add(label.id);
            let entry = this.edgeLabelCache.get(label.id);
            if (!entry) {
                const labelLayer = new Container();
                this.edgeLabelLayer.addChild(labelLayer);
                entry = { labels: [], labelLayer, usedAt: frame };
                this.edgeLabelCache.set(label.id, entry);
                changed = true;
            }
            if (!entry.labelLayer.visible) {
                entry.labelLayer.visible = true;
                changed = true;
            }
            if (this.labels(entry, [label]))
                changed = true;
            entry.usedAt = frame;
        }
        for (const [id, entry] of this.edgeLabelCache)
            if (!seen.has(id) && entry.labelLayer.visible) {
                entry.labelLayer.visible = false;
                changed = true;
            }
        if (this.textureBytes > this.cacheBytes || this.edgeLabelCache.size > 4096)
            for (const [id, entry] of [...this.edgeLabelCache].filter(([id]) => !seen.has(id)).sort((a, b) => a[1].usedAt - b[1].usedAt)) {
                if (this.textureBytes <= this.cacheBytes && this.edgeLabelCache.size <= 4096)
                    break;
                this.textureBytes -= entry.labels.reduce((sum, label) => sum + label.bytes, 0);
                entry.labelLayer.destroy({ children: true });
                for (const label of entry.labels)
                    this.retire(label.texture);
                this.edgeLabelCache.delete(id);
            }
        return changed;
    }
    paint(width: number, height: number, resolution: number, camera: Camera, edges: GpuEdge[], nodes: GpuNode[], dots: GpuDot[] = [], edgeLabels: GpuEdgeLabel[] = []) {
        if (this.lost)
            return false;
        // Sources retired last frame are safe to free now: the previous render's
        // batch no longer references them.
        if (this.retired.length) {
            for (const source of this.retired)
                source.destroy();
            this.retired.length = 0;
        }
        let changed = width !== this.width || height !== this.height || resolution !== this.resolution || this.world.x !== width / 2 + camera.x || this.world.y !== height / 2 + camera.y || this.world.scale.x !== camera.zoom;
        if (width !== this.width || height !== this.height || resolution !== this.resolution) {
            this.renderer.resize(width, height, resolution);
            this.width = width;
            this.height = height;
            this.resolution = resolution;
        }
        this.world.position.set(width / 2 + camera.x, height / 2 + camera.y);
        this.world.scale.set(camera.zoom);
        if (this.curves.paint(edges, camera.zoom)) changed = true;
        this.canvas.dataset.curveBuilds = String(this.curves.builds);
        if (this.ringBatch.paint(nodes, camera.zoom)) changed = true;
        const used = new Set<string>(), frame = ++this.frame;
        let order = 0;
        for (const n of nodes) {
            used.add(n.id);
            let cached = this.nodes.get(n.id);
            if (!cached) {
                cached = this.entry();
                this.nodes.set(n.id, cached);
                changed = true;
            }
            if (this.body(cached, n))
                changed = true;
            if (this.labels(cached, n.labels))
                changed = true;

            if (!cached.root.visible || cached.root.x !== n.x || cached.root.y !== n.y || cached.root.alpha !== n.alpha || cached.root.zIndex !== order)
                changed = true;
            cached.usedAt = frame;
            cached.node = n;
            for (const part of cached.parts) {
                part.visible = true;
                part.position.set(n.x, n.y);
                part.alpha = n.alpha;
                part.zIndex = order;
            }
            order++;
        }
        for (const [id, n] of this.nodes)
            if (!used.has(id) && n.root.visible) {
                for (const part of n.parts) part.visible = false;
                changed = true;
            }
        if (this.textureBytes > this.cacheBytes || this.nodes.size > this.cacheNodes) {
            const stale = [...this.nodes].filter(([id]) => !used.has(id)).sort((a, b) => a[1].usedAt - b[1].usedAt);
            for (const [id, n] of stale) {
                if (this.textureBytes <= this.cacheBytes && this.nodes.size <= this.cacheNodes)
                    break;
                this.remove(n);
                this.nodes.delete(id);
            }
        }
        if (this.drawDots(dots, frame))
            changed = true;
        if (this.drawEdgeLabels(edgeLabels, frame))
            changed = true;
        if (changed)
            this.renderer.render(this.stage);
        return true;
    }
    /** Camera-only frames keep topology, textures, body geometry and attention retained. */
    moveCamera(camera: Camera) {
        if (this.lost || !this.width) return false;
        this.world.position.set(this.width / 2 + camera.x, this.height / 2 + camera.y);
        this.world.scale.set(camera.zoom);
        this.curves.setZoom(camera.zoom);
        this.ringBatch.setZoom(camera.zoom);
        const size = labelSize(camera.zoom, this.width);
        for (const entry of this.nodes.values()) {
            if (!entry.root.visible || !entry.node) continue;
            const node = entry.node;
            if (node.iconEligible !== undefined) entry.icon.visible = Boolean(node.forceIcon || node.iconEligible && iconLegible(node.radius, camera.zoom));
            entry.pin.visible = node.pinned && camera.zoom > .38;
            for (let i = 0; i < node.labels.length; i++) {
                const label = node.labels[i], sprite = entry.labels[i].sprite;
                if (label.line === undefined && !label.caption) continue;
                const font = label.caption ? Math.min(13, Math.max(10, 10 * camera.zoom)) / camera.zoom : size;
                sprite.y = node.radius + 12 + (label.caption ? (label.titleLines || 0) * (size + 4) + 6 / camera.zoom : (label.line || 0) * (size + 4));
                sprite.scale.set(font / BASE_FONT / RASTER_SCALE);
            }
        }
        this.renderer.render(this.stage);
        return true;
    }
    destroy() {
        this.canvas.removeEventListener('webglcontextlost', this.onlost);
        this.canvas.removeEventListener('webglcontextrestored', this.onrestored);
        for (const node of this.nodes.values())
            this.remove(node);
        this.nodes.clear();
        for (const entry of this.edgeLabelCache.values()) {
            entry.labelLayer.destroy({ children: true });
            for (const label of entry.labels)
                label.texture.destroy(true);
        }
        this.retired.length = 0;
        this.edgeLabelCache.clear();
        this.dotsCache.clear();
        this.curves.destroy();
        this.ringBatch.destroy();
        this.stage.destroy({ children: true });
        this.dotTexture?.destroy(true);
        this.renderer.destroy();
    }
}
