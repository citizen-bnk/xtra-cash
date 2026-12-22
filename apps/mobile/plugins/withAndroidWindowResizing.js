const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = function withAndroidWindowResizing(config) {
  return withAndroidManifest(config, (result) => {
    const attributes = AndroidConfig.Manifest.getMainActivityOrThrow(result.modResults).$;
    const changes = new Set((attributes['android:configChanges'] ?? '').split('|').filter(Boolean));
    for (const change of ['orientation', 'screenSize', 'smallestScreenSize', 'screenLayout']) {
      changes.add(change);
    }
    attributes['android:configChanges'] = [...changes].join('|');
    attributes['android:resizeableActivity'] = 'true';
    return result;
  });
};
