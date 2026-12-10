import {mount,unmount} from 'svelte';
import InlineAttachment from './InlineAttachment.svelte';
import type {NodeViewRenderer} from '@tiptap/core';
import type {Attachment} from '../core/attachments';
import type {StorageAdapter} from '../core/model';
export interface MediaActions {transcription:()=>boolean;transcribe:(id:string)=>void;text:(id:string,text:string)=>void;insert:(text:string)=>void;remove:(id:string)=>void}
export function inlineMediaView(storage:StorageAdapter,lookup:(id:string)=>Attachment|undefined,actions:MediaActions):NodeViewRenderer{
 return ({node,editor,getPos})=>{
  const dom=document.createElement('span');dom.dataset.mediaReference=node.attrs.id;dom.contentEditable='false';dom.className='inline-media-block';
  const component=mount(InlineAttachment,{target:dom,props:{storage,getValue:()=>lookup(node.attrs.id),actions,onremove:()=>{const pos=getPos();if(typeof pos==='number')editor.commands.deleteRange({from:pos,to:pos+node.nodeSize});actions.remove(node.attrs.id);}}});
  return {dom,stopEvent:event=>event.target instanceof Element&&Boolean(event.target.closest('button,input,textarea,audio,video,summary')),ignoreMutation:()=>true,destroy(){void unmount(component);}};
 };
}
