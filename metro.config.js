const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

if (!config.resolver.assetExts.includes('pdfjs')) {
  config.resolver.assetExts.push('pdfjs');
}

module.exports = config;
