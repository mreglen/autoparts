const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

// Общий код лежит в mobile/app/shared — смотрим его через watchFolders и алиас @sg/shared.
// nodeModulesPaths намерено ограничен node_modules ЭТОГО приложения, чтобы shared-файлы
// не подтягивали react/react-native из mobile/app/node_modules (иначе ломаются контексты).
const sharedDir = path.resolve(__dirname, '../app/shared');

const config = getDefaultConfig(__dirname);

config.watchFolders = [...(config.watchFolders || []), sharedDir];
config.resolver = {
  ...config.resolver,
  nodeModulesPaths: [path.resolve(__dirname, 'node_modules')],
  extraNodeModules: {
    '@sg/shared': sharedDir,
    ...(config.resolver?.extraNodeModules || {}),
  },
};

module.exports = withNativeWind(config, { input: './global.css' });
