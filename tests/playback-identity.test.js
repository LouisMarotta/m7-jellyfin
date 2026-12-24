const assert = require('node:assert/strict');
const { test } = require('node:test');
const Module = require('node:module');
const path = require('node:path');

const service = { host: 'https://example.invalid/jellyfin', access_token: 'dummy-token-one' };
const bound = [];
const runtime = process.env.JELLYFIN_TEST_MODULES || '../src';
global.Plugin = { manifest: '{"id":"jellyfin","version":"1.2.0"}' };
global.Core = { storagePath: '/tmp/test' };
const stubs = {
  'movian/service': service,
  'movian/page': {},
  'movian/popup': {},
  'movian/http': { request() { throw Error('unexpected HTTP request in offline test'); } },
  'movian/sqlite': { DB: function () {
    this.query = function () {};
    this.step = function () { return null; };
    this.lastRowId = function () { return 7; };
  } },
  'native/metadata': { bindPlayInfo(root, key) { bound.push(key); } }
};
const original = Module._load;
Module._load = function (id, ...args) {
  return Object.prototype.hasOwnProperty.call(stubs, id) ? stubs[id] : original.call(this, id, ...args);
};

const View = require(path.join(runtime, 'view'));
const identity = require(path.join(runtime, 'playbackIdentity'));

function fixture() {
  service.host = 'https://example.invalid/jellyfin';
  const view = new View({ id: 'jellyfin', title: 'Jellyfin', path: '', trans: { l: key => key }, cache: { get() { return {}; }, set() {} } });
  view.api.setUser({ Id: 'user-a', ServerId: 'server-a' });
  view.setPageHeader = function () {};
  view.api.getItemData = function () {
    return { Name: 'Test film', MediaSources: [{ VideoType: 'VideoFile', Bitrate: 2000000, MediaStreams: [] }] };
  };
  view.api.getMediaLogo = function () { return 'logo'; };
  return view;
}

function page() {
  return {
    rows: [],
    metadata: {},
    model: {},
    haveMore() {},
    options: { createAction() {} },
    error(message) { this.failure = message; },
    appendItem(url, type, metadata) {
      const row = { root: { url, type, metadata } };
      this.rows.push(row);
      // The C API v2 and Go wrappers auto-bind video rows to navigation URLs.
      if (type === 'video') bound.push(url);
      return row;
    }
  };
}

function play(view, id, audio) {
  const target = page();
  view.showVideo(target, id, audio);
  assert.equal(target.type, 'video');
  assert.equal(target.failure, undefined);
  return JSON.parse(target.source.slice('videoparams:'.length));
}

test('catalog and player share exactly one credential-free playback key', () => {
  const view = fixture();
  const card = page();
  const item = { Id: 'movie-a', Type: 'Movie', MediaType: 'Video' };
  const nav = view.getMediaPath(item);
  assert.equal(nav.path, 'jellyfin:video:movie-a');
  assert.equal(nav.type, 'video');
  bound.length = 0;
  const row = view.appendMediaItem(card, nav.path, nav.type, { title: 'Film' }, item.Id);
  const first = play(view, item.Id, 1);
  assert.equal(row.root.type, 'video');
  assert.equal(row.root.url, nav.path);
  assert.deepEqual(bound, [first.canonicalUrl]);
  assert.equal(first.canonicalUrl, 'jellyfin:history:server%3Aserver-a:user-a:movie-a');
  assert.ok(first.sources[0].url.includes('dummy-token-one'));
  service.access_token = 'dummy-token-two';
  const second = play(view, item.Id, 2);
  assert.notEqual(first.sources[0].url, second.sources[0].url);
  assert.equal(first.canonicalUrl, second.canonicalUrl);
  assert.ok(!second.canonicalUrl.includes('dummy-token'));
  assert.ok(!second.canonicalUrl.includes('https'));
});

test('identity isolates episodes, users and servers, even if IDs contain delimiters', () => {
  const view = fixture();
  const first = view.api.historyKey('ep1');
  assert.notEqual(first, view.api.historyKey('ep2'));
  view.api.setUser({ Id: 'user-b', ServerId: 'server-a' });
  assert.notEqual(first, view.api.historyKey('ep1'));
  view.api.setUser({ Id: 'user-a', ServerId: 'server-b' });
  assert.notEqual(first, view.api.historyKey('ep1'));
  assert.notEqual(identity.canonicalUrl('a:b','c','d'), identity.canonicalUrl('a','b:c','d'));
  assert.equal(identity.canonicalUrl('server','user',undefined), null);
});

test('older server fallback uses a local server ID; stale host and missing account fail closed', () => {
  const view = fixture();
  let hits = 0;
  view.api.auth.getOrCreateServer = function () { hits++; return 17; };
  view.api.setUser({ Id: 'user-a' });
  assert.equal(view.api.historyKey('film'), 'jellyfin:history:local%3A17:user-a:film');
  assert.equal(view.api.historyKey('ep'), 'jellyfin:history:local%3A17:user-a:ep');
  assert.equal(hits, 1);
  service.host = 'https://other.invalid';
  assert.equal(view.api.historyKey('film'), null);
  const target = page();
  view.showVideo(target, 'film', -1);
  assert.match(target.failure, /identity is unavailable/);
  assert.equal(target.source, undefined);
  view.api.setUser({});
  assert.equal(view.api.historyKey('film'), null);
});

test('non-video rows retain ordinary routing, and missing identity never binds a fallback route', () => {
  const view = fixture();
  bound.length = 0;
  const target = page();
  const dir = view.appendMediaItem(target, 'jellyfin:series:1','directory', {}, '1');
  assert.equal(dir.root.type, 'directory');
  view.api.setUser({});
  const video = view.appendMediaItem(target, 'jellyfin:video:1','video', {}, '1');
  assert.equal(video.root.type, 'video');
  assert.deepEqual(bound, []);
  const episode = view.getMediaPath({ Id: 'ep-01', Type: 'Episode', MediaType: 'Video' });
  assert.deepEqual(episode, {path: 'jellyfin:video:ep-01', type: 'video'});
});

test('catalog, favorites, search and episode list use one matching history key', async () => {
  const view = fixture();
  const movie = { Id: 'movie', Name: 'Movie', Type: 'Movie', MediaType: 'Video' };
  const episode = { Id: 'episode', Name: 'Episode', Type: 'Episode', MediaType: 'Video' };
  const result = item => ({ Items: [item], TotalRecordCount: 1 });
  view.api.getItemsData = () => result(movie);
  view.api.getItems = () => result(movie);
  view.api.getSeasonEpisodes = () => result(episode);
  view.setSorting = () => {};
  view.setFilters = (page, cb) => cb();
  function check(render, id) {
    const target = page();
    bound.length = 0;
    render(target);
    assert.deepEqual(bound, [view.api.historyKey(id)]);
    assert.equal(target.rows.filter(row => row.root.type === 'video').length, 1);
  }
  check(p => view.showFavourites(p), 'movie');
  check(p => view.showSearch(p, 'Movie'), 'movie');
  check(p => view.showSeason(p, 'series', 'season'), 'episode');
  // The real library paginator uses a delayed callback.
  bound.length = 0;
  const target = page();
  view.showLibrary(target, 'library');
  await new Promise(resolve => setTimeout(resolve, 170));
  assert.deepEqual(bound, [view.api.historyKey('movie')]);
  assert.equal(target.rows.length, 1);
});

test('runtime duration is total seconds, independent of local time zone or days', () => {
  const view = fixture();
  const seconds = 25 * 3600 + 17;
  const item = view.api.parseItem({
    Id: 'long', Name: 'Long film', Type: 'Movie', MediaType: 'Video',
    RunTimeTicks: seconds * 10000000
  });
  assert.equal(item.duration, seconds);
});
