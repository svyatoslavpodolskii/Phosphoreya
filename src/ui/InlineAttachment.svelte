<script lang="ts">
 import AttachmentCard from './AttachmentCard.svelte';
 import type {Attachment} from '../core/attachments';
 import type {StorageAdapter} from '../core/model';
 let {getValue,storage,actions,onremove}:{getValue:()=>Attachment|undefined;storage:StorageAdapter;actions:{transcription:()=>boolean;transcribe:(id:string)=>void;text:(id:string,text:string)=>void;insert:(text:string)=>void};onremove:()=>void}=$props();
 const value=$derived(getValue());
</script>
{#if value}<AttachmentCard {value} {storage} {onremove} transcription={actions.transcription()} ontranscribe={()=>actions.transcribe(value!.id)} ontext={text=>actions.text(value!.id,text)} oninsertText={actions.insert}/>{:else}<span>Вложение недоступно</span>{/if}
