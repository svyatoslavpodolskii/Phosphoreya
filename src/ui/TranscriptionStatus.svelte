<script lang="ts">
 import {onMount} from 'svelte';
 import {subscribeAudio,cancelAudio,clearAudioStatus,type AudioStatus} from '../audio/service';
 let {onopen=(_id:string)=>{}}:{onopen?:(id:string)=>void}=$props();
 let state=$state<AudioStatus>({active:false,phase:'idle',message:''});
 onMount(()=>subscribeAudio(value=>state=value));
</script>
{#if state.phase!=='idle'&&state.phase!=='warm'}
 <details class="audio-status" data-phase={state.phase}><summary aria-label="Статус расшифровки" title="Расшифровка на устройстве">{state.active?'◌':state.phase==='error'?'!':'✓'}</summary>
 <div class="audio-status-panel"><strong>{state.active?'Обработка аудио':state.phase==='error'?'Не удалось завершить':'Готово'}</strong><p role="status">{state.message}</p>
 {#if state.active&&state.progress!==undefined}<progress max="100" value={state.progress}></progress>{/if}
 {#if state.note}<button onclick={()=>onopen(state.note!)}>К заметке</button>{/if}
 <button onclick={state.active?cancelAudio:clearAudioStatus}>{state.active?'Отменить':'Скрыть'}</button></div></details>
{/if}
<style>
 .audio-status{position:relative;color:var(--theme-muted)}summary{list-style:none;display:grid;place-items:center;min-width:36px;min-height:44px;cursor:pointer;font-size:22px}summary::-webkit-details-marker{display:none}
 .audio-status-panel{position:absolute;top:100%;right:0;width:min(300px,85vw);padding:16px;background:var(--theme-surface);color:var(--theme-text);border:1px solid var(--theme-border);border-radius:16px;z-index:30;font-size:13px}p{overflow-wrap:anywhere}progress{width:100%;accent-color:var(--theme-accent)}button{margin:4px;font-size:12px}
</style>
