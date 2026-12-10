import {test,expect} from '@playwright/test';
import {PNG} from 'pngjs';
import {focus,readMap} from '../e2e/helpers';
test('photo stays between editable paragraphs and backspace reveals its Markdown',async({page})=>{
 await page.goto('/');await expect(page.locator('canvas.map')).toBeVisible();await page.locator('canvas.map').press('n');
 await page.getByRole('textbox',{name:'Название',exact:true}).fill('Inline photo');
 const editor=page.getByRole('textbox',{name:'Визуальный текст',exact:true});await editor.fill('Before');await editor.press('End');await editor.press('Enter');
 const png=new PNG({width:8,height:8});png.data.fill(255);
 await page.getByLabel('Добавить медиа',{exact:true}).setInputFiles({name:'photo.png',mimeType:'image/png',buffer:PNG.sync.write(png)});
 await expect(editor.locator('img[alt="photo.png"]')).toBeVisible();await editor.press('ArrowRight');await editor.press('Enter');await page.keyboard.insertText('After');
 await page.getByRole('button',{name:'Готово',exact:true}).click();const map=await readMap(page);expect(map.atoms[0].content).toMatch(/Before[\s\S]*phosphoreya-asset:[\s\S]*After/);
 await focus(page,'Inline photo');await expect(editor.locator('img[alt="photo.png"]')).toBeVisible();await editor.locator('[data-media-reference]').click();await editor.press('Backspace');await expect(editor).toContainText('phosphoreya-asset:');
});
