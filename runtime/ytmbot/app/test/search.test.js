import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSongs, playNow, search } from '../src/search.js';
import { toCommand } from '../src/web.js';

const row = (id, title, sub, cover = 'https://lh3.googleusercontent.com/x') => ({ musicResponsiveListItemRenderer: {
  thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://small' }, { url: cover }] } } },
  flexColumns: [{ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title, navigationEndpoint: { watchEndpoint: { videoId: id } } }] } } },
    { musicResponsiveListItemFlexColumnRenderer: { text: { runs: sub.map(text => ({ text })) } } }], playlistItemData: { videoId: id } } });

test('läser låtar ur sökresultatet', () => {
  const json = { contents: { tabs: [{ musicShelfRenderer: { contents: [
    row('aaaaaaaaaaa', 'In The Stars', ['Benson Boone', ' • ', 'Pulse', ' • ', '3:37']),
    row('aaaaaaaaaaa', 'Dubblett', ['X']), row('ogiltigt', 'Fel', ['X']),
    row('bbbbbbbbbbb', 'Två', ['A', ' & ', 'B'], 'javascript:1')] } }] } };
  assert.deepEqual(parseSongs(json), [
    { id: 'aaaaaaaaaaa', title: 'In The Stars', artist: 'Benson Boone', duration: '3:37', cover: 'https://lh3.googleusercontent.com/x' },
    { id: 'bbbbbbbbbbb', title: 'Två', artist: 'A & B', duration: '', cover: null }]);
  assert.deepEqual(parseSongs({}), []);
});

test('sökningen har en reserv och tydliga fel', async () => {
  const song = [{ id: 'aaaaaaaaaaa' }];
  assert.equal(await search('x', { primary: async () => { throw new Error(); }, backup: async () => song }), song);
  await assert.rejects(search('x', { primary: async () => [], backup: null }), /Hittade inget/);
  await assert.rejects(search('  '), /Skriv/);
});

test('spela nu köar låten och hoppar till den', async () => {
  const id = 'aaaaaaaaaaa';
  const make = after => {
    const link = { ready: true, sent: [], state: { id: 'nuvarande__', playing: true, queue: [{ index: 3, id: 'gammal' }] }, send(c) { link.sent.push(c); if (c.cmd === 'enqueue') setTimeout(() => { link.state = after; }, 10); return true; } };
    return link;
  };
  const busy = make({ id: 'nuvarande__', playing: true, queue: [{ index: 3, id }] });
  await playNow(busy, id, { wait: 5 });
  assert.deepEqual(busy.sent, [{ cmd: 'enqueue', value: id, next: true }, { cmd: 'jump', value: 3, id }]);
  const empty = make({ id, playing: true, queue: [] });
  await playNow(empty, id, { wait: 5 });
  assert.equal(empty.sent.length, 1);
  await assert.rejects(playNow(make({ id: 'x', playing: true, queue: [] }), id, { wait: 2, tries: 3 }), /hann inte/);
  await assert.rejects(playNow({ ready: false }, id), /Stream Deck/);
  assert.deepEqual(toCommand({ cmd: 'add', id }), { cmd: 'enqueue', value: id, next: false });
  assert.throws(() => toCommand({ cmd: 'add', id: 'fel' }));
});
