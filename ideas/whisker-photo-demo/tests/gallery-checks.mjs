import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function checkGallery({command, evalJS, waitFor, tap, origin}) {
  const surface = "document.getElementById('whisker-root')?.shadowRoot";
  const label = name => `${surface}?.querySelector('[aria-label="${name}"]')`;
  const title = name => `${surface}?.textContent.includes('${name}')`;
  const open = async path => {
    await command('Page.navigate', {url: origin + path});
    await waitFor('document.readyState === "complete"');
  };
  const capture = async name => {
    const path = process.env.REMIO_SCREENSHOTS;
    if (!path) return;
    await mkdir(path, {recursive:true});
    const {data} = await command('Page.captureScreenshot');
    const png = Buffer.from(data, 'base64');
    await writeFile(join(path, name + '.png'), png);
    if (process.env.REMIO_BASELINE && name.startsWith('original-')) {
      const before = await readFile(join(process.env.REMIO_BASELINE, name + '.png'));
      assert.ok(png.equals(before), 'Visual difference: ' + name);
    }
  };
  const original = "document.getElementById('photo-library')?.shadowRoot";
  for (const width of [320,390]) {
    await command('Emulation.setDeviceMetricsOverride', {width,height:844,deviceScaleFactor:1,mobile:true});
    await open('/');
    await waitFor(`${original}?.querySelector('.tile canvas')`);
    await delay(750);
    const layout = await evalJS(`[...${original}.querySelectorAll('.tile')].slice(0,4).map(tile=>{
      const {x,y,width,height}=tile.getBoundingClientRect();return {x,y,width,height};
    })`);
    const [a,b,c,d] = layout;
    assert.equal(a.x, 0);
    assert.ok(Math.abs(a.width - a.height)<1 && Math.abs(c.x+c.width-width)<1);
    assert.equal(Math.round(b.x-a.width),1);
    assert.equal(Math.round(d.y-a.y-a.height),1);
    await capture('original-grid-'+width);
    await tap(60,125);
    await waitFor(`${original}.querySelector('.photo-frame.current img')?.naturalWidth > 0`);
    await delay(650);
    await capture('original-detail-'+width);
  }
  console.log('PASS: full-width square tiles, 1px gutters, original detail');
  if (process.env.REMIO_ORIGINAL_ONLY) return;

  await open('/?gallery');
  await waitFor(label('Photo 1'));
  await delay(500);
  await capture('shared-grid');
  await tap(333,735);
  await waitFor(label('Photo 13'));
  await tap(50,735);
  await waitFor(label('Photo 1'));
  await tap(60,130);
  await waitFor(label('一覧に戻る'));
  await waitFor(title('Photo 1'));
  await capture('shared-detail');
  const swipe = async (x,y,dx,dy) => {
    for (const [type,touchPoints] of [['touchStart',[{x,y}]],['touchMove',[{x:x+dx,y:y+dy}]],['touchEnd',[]]]) {
      await command('Input.dispatchTouchEvent',{type,touchPoints});
    }
  };
  await swipe(310,350,-220,0);
  await waitFor(title('Photo 2'));
  await swipe(190,260,0,180);
  await waitFor('!' + label('一覧に戻る'));
  await tap(344,34);
  await tap(60,130);
  await tap(315,130);
  await waitFor(title('選択項目を表示（2枚）'));
  await capture('shared-selected');
  await tap(344,34);
  await tap(60,803);
  await command('Input.insertText', {text:'none'});
  await tap(340,803);
  await waitFor(title('写真がありません'));
  console.log('PASS: shared pagination, swipe, vertical dismissal, selection and empty search');
  if (!process.env.REMIO_CHECK_CLIENTS) return;
  await open('/gallery/');
  await waitFor(label('photo-10.jpg'));
  await delay(500);
  await capture('client-grid');
  await tap(60,130);
  await waitFor(title('photo-10.jpg'));
  await swipe(300,380,-200,0);
  await waitFor(title('photo-16.jpg'));
  await capture('client-detail');
  await open('/catalog/');
  await waitFor(label('写真'));
  await tap(340,94);
  await waitFor(title('アイコンと通知'));
  await capture('catalog');
  console.log('PASS: staged sample gallery and catalog');
}
