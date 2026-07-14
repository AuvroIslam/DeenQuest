import { registerRootComponent } from 'expo';
import { Platform } from 'react-native';
import App from './App';

// Android home-screen widgets: register the headless task handler that Android
// invokes for widget lifecycle events. Guarded so iOS builds don't load the
// Android-only native module.
if (Platform.OS === 'android') {
  const { registerWidgetTaskHandler } = require('react-native-android-widget');
  const { widgetTaskHandler } = require('./src/widgets/widgetTaskHandler');
  registerWidgetTaskHandler(widgetTaskHandler);
}

registerRootComponent(App);
