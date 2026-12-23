module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    [
      'module:react-native-dotenv',
      {
        moduleName: '@env',
        path: '.env',
        allowUndefined: true,
        allowlist: [
          'AUTH_FUNCTION_URL',
          'USERS_FUNCTION_URL',
          'WIND_FUNCTION_URL',
          'WEATHER_FUNCTION_URL',
          'FIRMS_CLOUDFRONT_URL',
          'MAP_STYLE_URL',
        ],
      },
    ],
  ],
};
