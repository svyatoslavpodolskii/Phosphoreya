<script lang="ts">
 import {onMount} from 'svelte';
 import {subscribeAudio,cancelAudio,clearAudioStatus,type AudioStatus} from '../audio/service';
 let {onopen=(_id:string)=>{}}:{onopen?:(id:string)=>void}=$props();
 let state=$state<AudioStatus>({active:false,phase:'idle',message:''});
 onMount(()=>subscribeAudio(value=>state=value));
</script>
{#if state.phase!=='idle'&&state.phase!=='warm'}
 <details class="audio-status" data-phase={state.phase}><summary aria-label="Статус расшифровки" title="Расшифровка на устройстве">{#if state.active}<span class="spinner" aria-hidden="true"></span>{:else}{state.phase==='error'?'!':'✓'}{/if}</summary>
 <div class="audio-status-panel"><strong>{state.active?'Обработка аудио':state.phase==='error'?'Не удалось завершить':'Готово'}</strong><p role="status">{state.active?'Расшифровка…':state.message}</p>

 {#if state.note}<button onclick={()=>onopen(state.note!)}>К заметке</button>{/if}
 <button onclick={state.active?cancelAudio:clearAudioStatus}>{state.active?'Отменить':'Скрыть'}</button></div></details>
{/if}
<style>.spinner{width:18px;height:18px;border:2px solid var(--theme-border);border-top-color:currentColor;border-radius:50%;animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
 .audio-status{position:relative;color:var(--theme-muted)}summary{list-style:none;display:grid;place-items:center;min-width:36px;min-height:44px;cursor:pointer;font-size:22px}summary::-webkit-details-marker{display:none}
 .audio-status-panel{position:absolute;top:100%;right:0;width:min(300px,85vw);padding:16px;background:var(--theme-surface);color:var(--theme-text);border:1px solid var(--theme-border);border-radius:16px;z-index:30;font-size:13px}p{overflow-wrap:anywhere}button{margin:4px;font-size:12px}
</style>
