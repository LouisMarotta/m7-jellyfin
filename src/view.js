var page = require('movian/page');
var service = require('movian/service');
var popup = require('movian/popup');
const Utils = require('./utils');
const Api = require('./api');
const identity = require('./playbackIdentity');

var utils = new Utils();

class View {
  constructor(plugin) {
    this.plugin = plugin;
    this.trans = plugin.trans;
    this.cache = plugin.cache;
    this.routes = [
      {
        path: `start`,
        // view: this.showDebug
        view: this.showHome
      },
      {
        path: `favourites`,
        view: this.showFavourites
      },
      {
        path: `livetv`,
        view: this.showLiveTv
      },
      {
        path: `search:(.*)`,
        view: this.showSearch
      },
      {
        path: `library:(.*)`,
        view: this.showLibrary
      },
      {
        path: `series:(.*)`,
        view: this.showSeries
      },
      {
        path: `series:(.*):season:(.*)`,
        view: this.showSeason
      },
      {
        path: 'album:(.*)',
        view: this.showAlbum
      },
      {
        path: `video:(.*)`,
        view: this.trackSelect
      },
      {
        path: `video:(.*):atrack:(.*)`,
        view: this.showVideo
      },
      {
        path: 'credits',
        view: this.showCredits
      }
    ];

    this.api = new Api();
    this.user = {};

    this.filters = {
      'movies': 1,
      'tvseries': 1,
      'episodes': 1,
      'music': 1
    };
    this.sort_by = service.default_sort_by ?? null;
    this.sort_order = service.default_sort_order ?? null;
  }

  get prefix() {
    return this.plugin.id;
  }

  routing() {
    this.routes.forEach((route) => {
      new page.Route(`${this.prefix}:${route.path}`, route.view.bind(this));
    });
  }

  showHome(page) {
    page.options.createAction('update', this.trans.l('action.update', { plugin_name: this.plugin.title }), () => {
      popup.notify(this.trans.l('plugin.updating', { plugin_name: this.plugin.title }), 5);
      page.redirect(Utils.getLatestPlugin());
    });

    page.options.createAction('credits', this.trans.l('action.credits'), () => {
      page.redirect(`${this.prefix}:credits`);
    });

    this.setPageHeader(page, this.trans.l('plugin.loading'));
    page.model.contents = 'home';
    page.contents = 'home';
    page.type = 'home';

    if (!service.host) {
      page.metadata.name = this.trans.l('auth.missing_credentials.title');
      page.error(this.trans.l('auth.missing_credentials', { provider_name: "Jellyfin" }));
      return;
    }

    // Reuse a stored token; only log in again if it is missing or rejected.
    if (!service.access_token) {
      service.access_token = this.api.auth.loadToken();
    }

    if (service.access_token) {
      var validation = this.api.auth.validateToken(service.access_token);

      if (validation.valid) {
        this.user = validation.user;
        this.api.setUser(this.user);
      } else {
        service.access_token = '';
        this.api.auth.clearToken();
      }
    }

    if (!service.access_token) {
      if (!service.username || !service.password) {
        page.metadata.name = this.trans.l('auth.missing_credentials.title');
        page.error(this.trans.l('auth.missing_credentials', { provider_name: "Jellyfin" }));
        page.loading = false;
        return;
      }

      var authentication = this.api.auth.authenticate();

      if (!authentication.success) {
        page.metadata.name = this.trans.l('auth.failed.title');
        page.error(this.trans.l(authentication.error, {
          provider_name: 'Jellyfin',
          statuscode: authentication.statuscode ?? 0
        }));
        page.loading = false;
        return;
      }

      if (typeof authentication.user !== 'undefined') {
        this.user = authentication.user;
        this.api.setUser(this.user);
      }
      if (typeof authentication.accessToken !== 'undefined') {
        service.access_token = authentication.accessToken;
      }
    }

    var libraries = this.api.getLibraries();
    this.setPageHeader(page, this.api.host);
    page.appendItem(`${this.prefix}:search:`, 'search', { title: this.trans.l('') });

    var items = libraries.Items ?? [];
    if (items.length > 0) {
      page.appendItem('', 'separator', { title: this.trans.l('home.libraries') });
      items.forEach(item => {
        let { path, type } = this.getMediaPath(item);
        page.appendItem(path, type, {
          title: item.Name,
          icon: this.api.getItemImage(item.Id, 'Primary')
        });
        this.cache.set(`library:${item.Id}`, item);
      });
    }

    // Favourite
    page.appendItem('', 'separator', { title: this.trans.l('home.groups') });
    page.appendItem(`${this.prefix}:favourites`, 'directory', {
      title: this.trans.l('home.favourites'),
      icon: Plugin.path + 'assets/icons/favourites.png'
    });

    // Live TV
    page.appendItem('', 'separator', { title: this.trans.l('home.livetv') });
    page.appendItem(`${this.prefix}:livetv`, 'directory', {
      title: this.trans.l('home.livetv'),
      icon: Plugin.path + 'assets/icons/livetv.png'
    });

    page.appendItem('', 'separator', '');
    page.loading = false;
  }

  showFavourites = (page, query) => {
    this.setPageHeader(page, this.trans.l('plugin.loading'));

    let extraParams = {
      "Filters": 'IsFavorite',
      "IncludeItemTypes": ['Movie', 'Series'].join(',')
    }

    let data = this.api.getItemsData(null, 0, 100, this.sort_by, this.sort_order, extraParams)
    let items = data?.Items ?? [];

    items.forEach((item) => {
      let mediaItem = this.api.parseItem(item);
      let { path, type } = this.getMediaPath(item);
      let pageItem = this.appendMediaItem(page, path, type, mediaItem, item.Id);
      if (item.Id && mediaItem) {
        this.cache.set(`item:${item.Id}`, mediaItem);
      }
    });

    page.entries = data.TotalRecordCount;
    page.haveMore(false);
    page.loading = false;
    page.metadata.title = this.trans.l('home.favourites');
  }

  showLiveTv = (page) => {
    this.setPageHeader(page, this.trans.l('home.livetv'));

    page.model.contents = 'grid';
    page.contents = 'list';
    page.metadata.title = this.trans.l('home.livetv');

    var offset = 0;
    var limit = 50;
    var hasMore = true;

    function browse() {
      if (!hasMore) return;

      setTimeout(() => {
        var data = this.api.getLiveTvChannels(offset, limit, this.sort_by, this.sort_order);

        let items = data.Items ?? [];
        items.forEach((item) => {
          let mediaItem = this.api.parseItem(item);
          let { path, type } = this.getMediaPath(item);
          this.appendMediaItem(page, path, type, mediaItem, item.Id);
        });

        offset += items.length;
        let totalEntries = data.TotalRecordCount;
        hasMore = offset < totalEntries;
        page.entries = totalEntries;
        page.haveMore(hasMore);
        page.loading = false;
      }, 125);
    }

    this.setSorting(page, () => {
      offset = 0;
      hasMore = true;
      browse.bind(this)();
    });

    page.asyncPaginator = browse.bind(this);
    browse.bind(this)();
  }

  showSearch = (page, query) => {
    this.setPageHeader(page, this.trans.l('plugin.loading'));

    page.model.contents = 'grid';
    page.contents = 'list';
    page.metadata.title = this.trans.l('search.title', { query: query });

    let search = () => {
      let data = this.api.getItems(query, 100, this.filters);
      let items = data.Items ?? [];

      if (items.length > 0) {
        let categories = {
          'movies': items.filter((item) => ['Movie'].indexOf(item.Type) > -1),
          'series': items.filter((item) => ['Series'].indexOf(item.Type) > -1),
          'episode': items.filter((item) => ['Episode'].indexOf(item.Type) > -1),
          'music': items.filter((item) => ['MusicAlbum'].indexOf(item.Type) > -1),
        }

        Object.entries(categories).forEach(([key, items]) => {
          if (items.length > 0) {
            page.appendItem('', 'separator', { title: this.trans.l(`search.${key}`) });
            items.forEach((item) => {
              let mediaItem = this.api.parseItem(item);
              let { path, type } = this.getMediaPath(item);
              this.appendMediaItem(page, path, type, mediaItem, item.Id);
            });
          }
        });
      } else {
        page.error(this.trans.l('search.no_results', { query: query }));
      }
    }
    this.setFilters(page, search);

    page.loading = false;
  }

  showLibrary = (page, id) => {
    this.setPageHeader(page, this.trans.l('plugin.loading'));

    let title = '';
    try {
      let pageData = this.cache.get(`library:${id}`);
      title = pageData.Name;
    } catch (e) { }

    page.model.contents = 'grid';
    page.contents = 'list';
    page.metadata.title = title;

    var offset = 0;
    var limit = 20;
    var hasMore = true;

    function browse() {
      if (!hasMore) return;

      setTimeout(() => {
        var data = this.api.getItemsData(id, offset, limit, this.sort_by, this.sort_order);

        let items = data.Items ?? [];
        items.forEach((item) => {
          let mediaItem = this.api.parseItem(item);
          let { path, type } = this.getMediaPath(item);
          let pageItem = this.appendMediaItem(page, path, type, mediaItem, item.Id);

          if (item.Id && mediaItem) {
            this.cache.set(`item:${item.Id}`, mediaItem);
          }
        });

        offset += items.length;
        let totalEntries = data.TotalRecordCount;
        hasMore = offset < totalEntries;
        page.entries = totalEntries;
        page.haveMore(hasMore);
        page.loading = false;
      }, 125);
    }

    this.setSorting(page, () => {
      offset = 0;
      hasMore = true;
      browse.bind(this)();
    });

    page.asyncPaginator = browse.bind(this);
    browse.bind(this)();
  }

  showSeries = (page, series) => {
    this.setPageHeader(page, this.trans.l('plugin.loading'));

    let title = '';
    try {
      let pageData = this.cache.get(`item:${series}`);
      title = pageData.title;
    } catch (e) { }

    page.model.contents = 'grid';
    page.contents = 'list';
    page.metadata.title = title;

    var response = this.api.getSeriesSeasons(series);
    var seasons = response.Items ?? [];

    seasons.forEach((season) => {
      this.cache.set(`series:${series}:season:${season.Id}`, season);
      var mediaItem = {
        title: season.Name,
        icon: this.api.getItemImage(season.Id, 'Primary', {
          fillHeight: 319,
          fillWidth: 221,
          quality: 96
        })
      }

      let { path, type } = this.getMediaPath(season, { 'series': series, 'season': season.Id });
      this.appendMediaItem(page, path, type, mediaItem, season.Id);
    });

    page.loading = false;
  }

  showSeason = (page, series, season) => {
    this.setPageHeader(page, this.trans.l('plugin.loading'));

    let title = '';
    try {
      let pageData = this.cache.get(`series:${series}:season:${season}`);
      title = pageData.Name;
    } catch (e) { }

    page.model.contents = 'grid';
    page.contents = 'grid';
    page.metadata.title = title;

    var response = this.api.getSeasonEpisodes(series, season);
    var episodes = response.Items ?? [];

    episodes.forEach((episode) => {
      var mediaItem = this.api.parseItem(episode);
      var { path, type } = this.getMediaPath(episode);
      let pageItem = this.appendMediaItem(page, path, type, mediaItem, episode.Id)
    });

    page.loading = false;
  }

  showAlbum = (page, album) => {
    this.setPageHeader(page, this.trans.l('plugin.loading'));

    let title = '';
    try {
      let pageData = this.cache.get(`item:${album}`);
      title = pageData.Name;
    } catch (e) { }

    page.model.contents = 'list';
    page.contents = 'list';
    page.metadata.title = title;

    let songs = this.api.getAlbumSongs(album)['Items'] ?? [];
    songs.forEach((song) => {
      var mediaItem = this.api.parseItem(song);
      var { path, type } = this.getMediaPath(song, { 'album': album });
      let pageItem = this.appendMediaItem(page, path, type, mediaItem, song.Id)
    });

    page.loading = false;
  }

  trackSelect = (page, id) => {
    this.setPageHeader(page, this.trans.l('plugin.loading'));
    page.model.contents = 'list';
    page.contents = 'list';

    const item = this.api.getItemData(id);
    const streams = item.MediaStreams ?? [];

    const audios = streams.filter(s => s.Type === 'Audio');

    if (audios.length > 1) {
      audios.forEach(stream => page.appendItem(
        `${this.prefix}:video:${id}:atrack:${stream.Index}`,
        'default',
        {
          title: stream.DisplayTitle || stream.Title,
          icon: 'skin://icons/ic_audiotrack_48px.svg'
        }
      ));
      page.metadata.title = this.trans.l('action.select.audio');
      page.loading = false;
    } else {
      page.redirect(`${this.prefix}:video:${id}:atrack:-1`);
    }
  }

  showVideo = (page, id, atrack) => {
    var canonicalUrl = this.api.historyKey(id);
    if (!canonicalUrl) {
      page.loading = false;
      return page.error('Jellyfin playback identity is unavailable. Open Jellyfin home and sign in again.');
    }

    page.type = 'video';
    this.setPageHeader(page, this.trans.l('plugin.loading'));
    var media = this.api.getItemData(id);

    page.options.createAction('update', this.trans.l('action.update', { plugin_name: this.plugin.title }), () => {
      popup.notify(this.trans.l('plugin.updating', { plugin_name: this.plugin.title }), 5);
      page.redirect(Utils.getLatestPlugin());
    });

    page.options.createAction('credits', this.trans.l('action.credits'), () => {
      page.redirect(`${this.prefix}:credits`);
    });

    var bitrate = 5616000; // 1080p
    var defaultSubtitleSource = 'Jellyfin';
    var subtitles = [];

    var sources = media.MediaSources ?? [];
    sources.forEach((source) => {
      if (source.VideoType == "VideoFile") {
        bitrate = source.Bitrate;

        var streams = source.MediaStreams ?? [];
        streams.forEach((stream, j) => {
          if (stream.Type === 'Subtitle') {
            let subtitleParams = utils.paramsToString({
              ApiKey: service.access_token
            });
            subtitles.push({
              title: stream.DisplayTitle || stream.Title,
              url: `${this.api.host}/Videos/${id}/${source.Id}/Subtitles/${j}/Stream.${service.subtitle_format || 'srt'}?${subtitleParams}`,
              language: stream.Language,
              source: defaultSubtitleSource,
            });
          }
        });
      }
    });

    // popup.notify(JSON.stringify(media), 3);


    var url = `${this.api.host}/Videos/${id}/master.m3u8`;
    var params = {
      ApiKey: service.access_token,
      static: false,
      VideoCodec: ['h264'].join(','),
      // VideoCodec: 'av1,h264,vp9',
      // VideoCodec: 'mkv',
      // VideoCodec: 'mp4',

      VideoBitrate: bitrate,
      AudioCodec: ['aac', 'opus', 'flac'].join(','),
      // AudioCodec: 'mp3',
      MediaSourceId: id,
      RequireAvc: false,
      EnableAudioVbrEncoding: false,
      TranscodingMaxAudioChannels: 2,
      // SegmentContainer: 'mp4',
      MinSegments: 1,
      BreakOnNonKeyFrames: true,
      'hevc-level': 120,
      'hevc-videobitdepth': 8,
      'h264-profile': ['high', 'main', 'baseline', 'constrainedbaseline'].join(','),
      'h264-rangetype': 'SDR',
      'h264-level': 52,
      'h264-deinterlace': true
    };

    atrack = parseInt(atrack);
    if (atrack > 0)
      params.AudioStreamIndex = atrack;

    // Video won't be shown on PS3 if resolution is higher than 1080p
    if (Utils.isPS3()) {
      params.maxWidth = 1920;
      params.maxHeight = 1080;
    }

    url = url + '?' + utils.paramsToString(params);
    // popup.notify(url, 3);

    var videoParams = {
      title: media.Name,
      icon: this.api.getMediaLogo(id),
      canonicalUrl: canonicalUrl,
      sources: [{
        url: url,
        // mimetype: 'mkv'
        extension: 'm3u8',
        mimetype: 'hls',
        mime: 'hls'
      }],
      no_subtitle_scan: true,
      no_fs_scan: true,
      subtitles: subtitles,
    }
    if (typeof media.ProviderIds !== 'undefined' && typeof media.ProviderIds.Imdb !== 'undefined') {
      videoParams.imdbid = media.ProviderIds.Imdb;
    }

    var source = 'videoparams:' + JSON.stringify(videoParams);
    page.type = 'video';
    // page.redirect('videoparams:' + JSON.stringify(videoParams));
    // console.log(source);
    // page.redirect(source);
    // page.type = 'video';

    page.source = source;
    page.loading = false;
  }

  showCredits = (page) => {
    this.setPageHeader(page, "Credits");
    page.contents = 'list';
    page.type = 'directory';
    page.model.contents = 'grid';

    page.loading = false;
    page.appendPassiveItem(
      'directory',
      { 'url': '' },
      {
        'title': this.trans.l('credits.github'),
        'icon': Plugin.path + 'assets/github.png'
      },
    );
    page.appendPassiveItem(
      'directory',
      { 'url': '' },
      {
        'title': this.trans.l('credits.kofi'),
        'icon': Plugin.path + 'assets/kofi.png'
      },
    );
  }

  showDebug = (page) => {
    page.metadata.glwview = Plugin.path + "views/loading.view";
    page.type = 'raw';
    page.loading = false;

    page.model.metadata.progress = 10;
  }

  setPageHeader(page, title) {
    if (page.metadata) {
      page.metadata.title = title;
      page.metadata.icon = this.plugin.logo;
      page.metadata.background = this.plugin.path + "assets/jellyfin_bg.png";
    }
    page.type = "directory";
    page.contents = "items";
    page.entries = 0;
    page.loading = true;
  }

  setFilters(page, callback = {}) {
    let filters = {};
    Object.entries(this.filters).forEach(([key, value]) => {
      filters[key] = { title: this.trans.l(`search.filters.${key}`), value: value };
    })

    let optionChanged = (value, type) => {
      this.filters[type] = value;
      page.flush();
      if (typeof callback === 'function') {
        callback(value);
      }
    };

    page.options.createDivider(this.trans.l('search.filters.title'));
    Object.entries(filters).forEach(([key, data]) => {
      page.options.createBool(key, data.title, data.value, (value) => {
        optionChanged(value, key);
      });
    });

  }

  setSorting(page, callback = false) {
    let sortByOpts = [];
    let sortOrderOpts = [
      ['asc', this.trans.l('sort.order_asc'), false],
      ['desc', this.trans.l('sort.order_desc'), false]
    ];

    Object.entries(Api.sortOptions).forEach(([key, value]) => {
      sortByOpts.push([value, this.trans.l('sort.' + key), false]);
    });

    sortByOpts.forEach((opt, index) => {
      if (opt[0] == this.sort_by) {
        sortByOpts[index][2] = true;
      }
    });

    sortOrderOpts.forEach((opt, index) => {
      if (opt[0] == this.sort_order) {
        sortOrderOpts[index][2] = true;
      }
    });

    let optionChanged = (value, type) => {
      this[type] = value;
      page.flush();
      if (typeof callback === 'function') {
        callback(value);
      }
    };

    page.options.createMultiOpt('sort_by', this.trans.l('page.sort_by'), sortByOpts, (value) => {
      optionChanged(value, 'sort_by');
    });

    page.options.createMultiOpt('sort_order', this.trans.l('page.sort_order'), sortOrderOpts, (value) => {
      optionChanged(value, 'sort_order');
    });
  }

  appendMediaItem(page, path, type, metadata, id) {
    const key = type === 'video' ? this.api.historyKey(id) : null;
    return identity.appendItem(page, path, type, metadata, key);
  }

  getMediaPath(item, context = {}) {
    context = { prefix: this.prefix, ...context }
    return this.api.getMediaPath(item, context);
  }

}

module.exports = View;
