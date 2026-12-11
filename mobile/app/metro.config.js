const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

// Общий код обоих приложений: shared/ лежит внутри этого проекта,
// приложение продавца подключает тот же каталог через @sg/shared.
config.resolver = {
  ...config.resolver,
  extraNodeModules: {
    '@sg/shared': path.resolve(__dirname, 'shared'),
    ...(config.resolver?.extraNodeModules || {}),
  },
};

module.exports = withNativeWind(config, { input: './global.css' });
