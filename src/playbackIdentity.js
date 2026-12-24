// Identity, navigation and the authenticated media URL have different lifetimes.
function canonicalUrl(serverId, userId, itemId) {
  if (![serverId, userId, itemId].every(function (value) {
    return typeof value === 'string' && value.length > 0;
  })) return null;

  return 'jellyfin:history:' + [serverId, userId, itemId].map(encodeURIComponent).join(':');
}

function appendItem(page, path, type, metadata, key) {
  if (type !== 'video') return page.appendItem(path, type, metadata);

  // Creating a video directly binds its route URL in Movian. The player
  // writes history under key, so bind just that key after setting the type.
  var row = page.appendItem(path, 'directory', metadata);
  row.root.type = 'video';
  if (key) require('native/metadata').bindPlayInfo(row.root, key);
  return row;
}

module.exports = { canonicalUrl, appendItem };
