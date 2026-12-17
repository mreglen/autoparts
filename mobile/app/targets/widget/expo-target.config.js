/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: "widget",
  name: "SgWidgets",
  displayName: "Свой Гараж — Календарь",
  deploymentTarget: "17.0",
  entitlements: {
    "com.apple.security.application-groups": [
      "group.ru.svoygarage.autoservice",
    ],
  },
};
