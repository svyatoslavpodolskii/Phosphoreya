import {test,expect} from '@playwright/test';
import {PNG} from 'pngjs';
import {focus} from '../e2e/helpers';
function recording(seed:number){
 const wav=Buffer.alloc(44+16000*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);wav.writeInt16LE(seed,44);return wav;
}
for(const width of [390,1280])test(`seven attachments stay below text at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.goto('/');await expect(page.locator('canvas.map')).toBeVisible();await page.locator('canvas.map').press('n');
 await page.getByRole('textbox',{name:'Название',exact:true}).fill('Media collection');
 const editor=page.getByRole('textbox',{name:'Визуальный текст',exact:true});await editor.fill('Before and after: editable text');
 const files=Array.from({length:7},(_,i)=>{const png=new PNG({width:96+i,height:72});png.data.fill(180+i);return i%2===0?{name:`photo-${i}.png`,mimeType:'image/png',buffer:PNG.sync.write(png)}:{name:`audio-${i}.wav`,mimeType:'audio/wav',buffer:recording(i)};});
 await page.getByLabel('Добавить медиа',{exact:true}).setInputFiles(files);
 await expect(page.locator('.attachment-card')).toHaveCount(7);await expect(editor.locator('.attachment-card')).toHaveCount(0);await expect(page.locator('.transcribe')).toHaveCount(0);
 await page.getByRole('button',{name:'Готово',exact:true}).click();await focus(page,'Media collection');
 await expect(page.locator('.attachment-card')).toHaveCount(7);await expect(editor).toContainText('Before and after');
 for(const card of await page.locator('.attachment-card').all()){
  await card.scrollIntoViewIfNeeded();await expect(card).toBeVisible();
  const bounds=await card.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
  expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 }
 await page.screenshot({path:`artifacts/attachments-${width}.png`});
});
