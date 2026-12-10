import {test,expect} from '@playwright/test';
import {PNG} from 'pngjs';
import {makeAtom,makeLink} from '../../src/core/model';
import {importMap} from './helpers';
for(const distance of [220,1000])test('GPU draws links with endpoint distance '+distance,async({page})=>{
 await page.setViewportSize({width:1280,height:800});
 await page.addInitScript(()=>{for(const p of [WebGLRenderingContext.prototype,WebGL2RenderingContext.prototype]){const get=p.getParameter;p.getParameter=function(n:number){return n===37446?'GPU test fixture':get.call(this,n);};}});
 const errors:string[]=[];page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');await expect(page.locator('canvas.map')).toHaveAttribute('data-renderer','webgl');
 const atoms=[makeAtom({id:'a',title:'A',x:-distance,y:0,pinned:true}),makeAtom({id:'b',title:'B',x:distance,y:0,pinned:true})];
 await importMap(page,{atoms,links:[makeLink('a','b')]});await page.waitForTimeout(500);
 const png=PNG.sync.read(await page.locator('.gpu-map-host canvas').screenshot());let lit=0;
 for(let y=380;y<430;y++)for(let x=560;x<720;x++){const i=(y*png.width+x)*4;const base=(350*png.width+x)*4;if(png.data[i]+png.data[i+1]+png.data[i+2]-png.data[base]-png.data[base+1]-png.data[base+2]>15)lit++;}
 await page.screenshot({path:`artifacts/edge-regression-${distance}.png`});expect(errors).toEqual([]);expect(lit).toBeGreaterThan(30);
});
