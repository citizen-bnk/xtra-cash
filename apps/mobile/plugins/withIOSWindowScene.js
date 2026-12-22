const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');

// Backport scene-based startup for the SDK 54 template when building with Xcode 27.
const legacyWindow = `#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif`;

const sceneDelegate = `
final class XtraWindowSceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connection: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
          let app = UIApplication.shared.delegate as? AppDelegate,
          let factory = app.reactNativeFactory else { return }

    let sceneWindow = UIWindow(windowScene: windowScene)
    window = sceneWindow
    app.window = sceneWindow
    var options = app.sceneLaunchOptions ?? [:]

    if let context = connection.urlContexts.first {
      options[.url] = context.url
      forward(context, to: app)
    } else if let activity = connection.userActivities.first(where: { $0.webpageURL != nil }) {
      options[.url] = activity.webpageURL
      forward(activity, to: app)
    }

    factory.startReactNative(withModuleName: "main", in: sceneWindow, launchOptions: options)
    app.sceneLaunchOptions = nil
  }

  func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    guard let app = UIApplication.shared.delegate as? AppDelegate else { return }
    for context in contexts { forward(context, to: app) }
  }

  func scene(_ scene: UIScene, continue activity: NSUserActivity) {
    guard let app = UIApplication.shared.delegate as? AppDelegate else { return }
    forward(activity, to: app)
  }

  private func forward(_ context: UIOpenURLContext, to app: AppDelegate) {
    var options: [UIApplication.OpenURLOptionsKey: Any] = [.openInPlace: context.options.openInPlace]
    options[.sourceApplication] = context.options.sourceApplication
    options[.annotation] = context.options.annotation
    _ = app.application(UIApplication.shared, open: context.url, options: options)
  }

  private func forward(_ activity: NSUserActivity, to app: AppDelegate) {
    _ = app.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
  }
}
`;

function migrateAppDelegate(source) {
  if (source.includes('class XtraWindowSceneDelegate:')) return source;
  const windowProperty = '  var window: UIWindow?';
  if (!source.includes(legacyWindow) || !source.includes(windowProperty)) {
    throw new Error('The Expo AppDelegate template changed. Review the XTRA-CASH iOS scene plugin.');
  }
  return source
    .replace(windowProperty, windowProperty + '\n  var sceneLaunchOptions: [UIApplication.LaunchOptionsKey: Any]?')
    .replace(legacyWindow, '    sceneLaunchOptions = launchOptions') + '\n' + sceneDelegate;
}

module.exports = function withIOSWindowScene(config) {
  config = withInfoPlist(config, (result) => {
    result.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [{
          UISceneConfigurationName: 'XTRA-CASH',
          UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).XtraWindowSceneDelegate',
        }],
      },
    };
    return result;
  });
  return withAppDelegate(config, (result) => {
    result.modResults.contents = migrateAppDelegate(result.modResults.contents);
    return result;
  });
};
module.exports.migrateAppDelegate = migrateAppDelegate;
