import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const SITE = process.env.SITE || 'http://127.0.0.1:8899';
const SONG = process.env.SONG_URL || 'https://www.bilibili.com/video/BV1xx411c7mD';
const CHROME = process.env.CHROME_PATH;
const PROXY = process.env.PLAYWRIGHT_PROXY;

async function state(roomCode, token) {
  const response = await fetch(`${SITE}/api/room/${roomCode}/state?token=${encodeURIComponent(token)}`);
  assert.equal(response.status, 200, 'state endpoint should authorize the player');
  return response.json();
}

async function waitForQueuedSubmission(roomCode, token) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const current = await state(roomCode, token);
    if (current.submissions.some((submission) => submission.state === 'queued')) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('song parsing did not produce a queued submission in time');
}

async function joinFromRoomLink(context, roomCode, nickname) {
  const page = await context.newPage();
  await page.goto(`${SITE}/#/room/${roomCode}`, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('你的昵称').fill(nickname);
  await page.getByRole('button', { name: '立即加入' }).click();
  await page.waitForFunction(() => !!localStorage.getItem('gs_playerToken'), { timeout: 10000 });
  await page.waitForSelector('text=房间 ' + roomCode, { timeout: 10000 });
  return page;
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    ...(CHROME ? { executablePath: CHROME } : {}),
    ...(PROXY ? { proxy: { server: PROXY } } : {}),
  });
  try {
    const hostContext = await browser.newContext();
    const host = await hostContext.newPage();
    await host.goto(`${SITE}/`, { waitUntil: 'networkidle' });
    await host.getByPlaceholder('你的昵称').first().fill('主持人');
    await host.getByRole('button', { name: /B.*房主也玩/ }).click();
    await host.getByRole('button', { name: '创建房间 →' }).click();
    await host.waitForURL('**/#/room/*');
    const roomCode = host.url().match(/room\/([A-Z0-9]{6})/)?.[1];
    assert.ok(roomCode, 'room code should be created');
    const hostToken = await host.evaluate(() => localStorage.getItem('gs_playerToken'));
    assert.ok(hostToken, 'host token should be stored');

    const alice = await joinFromRoomLink(await browser.newContext(), roomCode, 'Alice');
    const bob = await joinFromRoomLink(await browser.newContext(), roomCode, 'Bob');
    const aliceToken = await alice.evaluate(() => localStorage.getItem('gs_playerToken'));
    assert.ok(aliceToken, 'Alice token should be stored');

    await host.getByRole('button', { name: /开第 1 轮/ }).click();
    await alice.getByPlaceholder('粘贴网易云 / B站 / Spotify 链接').fill(SONG);
    await alice.getByRole('button', { name: '投递 →' }).click();
    await waitForQueuedSubmission(roomCode, aliceToken);
    await host.getByRole('button', { name: '关闭投递窗口' }).click();
    await host.getByRole('button', { name: '开始下一首' }).click();
    await bob.getByRole('heading', { name: '猜是谁分享的？' }).waitFor({ timeout: 10000 });

    await bob.reload({ waitUntil: 'networkidle' });
    await bob.getByRole('heading', { name: '猜是谁分享的？' }).waitFor({ timeout: 10000 });
    assert.ok(await bob.locator('audio[src]').count(), 'refresh should restore the active audio source');
    await bob.getByRole('button', { name: 'Alice' }).click();

    const late = await joinFromRoomLink(await browser.newContext(), roomCode, 'Late');
    const lateToken = await late.evaluate(() => localStorage.getItem('gs_playerToken'));
    assert.ok(lateToken, 'Late token should be stored');
    await late.getByRole('heading', { name: '中途加一首歌' }).waitFor({ timeout: 10000 });
    await late.getByPlaceholder('粘贴网易云 / B站 / Spotify 链接').fill(SONG);
    await late.getByRole('button', { name: '投递 →' }).click();
    await waitForQueuedSubmission(roomCode, lateToken);

    const duringPlay = await state(roomCode, hostToken);
    assert.ok(duringPlay.playState?.revealAt, 'server should schedule the 20-second reveal');
    assert.equal(duringPlay.submissions.some((submission) => submission.trackName === '字幕君交流场所'), false, 'B-mode host must not receive an unrevealed title');
    assert.ok(duringPlay.queueSlots.length >= 4, 'queue should include the late song plus 2-3 blind slots');

    await host.getByRole('heading', { name: '揭晓！' }).waitFor({ timeout: 28000 });
    await host.getByRole('button', { name: '活动卡片' }).click();
    await host.getByRole('heading', { name: '这场猜歌夜' }).waitFor({ timeout: 10000 });
    await host.screenshot({ path: '/tmp/guess-song-m6-activity-card.png', fullPage: true });
    await host.getByRole('button', { name: '关闭' }).click();
    const revealed = await state(roomCode, hostToken);
    assert.ok(revealed.playState?.nextAt, 'reveal should schedule automatic next song');
    assert.equal(revealed.revealResult, undefined, 'state endpoint returns sanitized views only');

    await host.waitForTimeout(11500);
    const next = await state(roomCode, hostToken);
    assert.ok(next.playState, 'next real song should start automatically');
    assert.notEqual(next.playState.submissionId, duringPlay.playState.submissionId, 'automatic next must advance to a different song');
    assert.ok(next.playState.revealAt, 'new song should receive a fresh reveal timer');

    console.log(JSON.stringify({ ok: true, roomCode, firstSong: duringPlay.playState.submissionId, secondSong: next.playState.submissionId }));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
