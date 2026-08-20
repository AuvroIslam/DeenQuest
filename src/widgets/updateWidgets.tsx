import { Platform } from 'react-native';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { getTodayTimings } from '../lib/prayer-service';
import { computeWidgetData, EMPTY_WIDGET_DATA, WidgetData } from './widgetData';
import { renderVariant, WIDGET_VARIANTS } from './widgetTaskHandler';

/**
 * Push fresh prayer data to any placed widgets. Called after the app fetches
 * new timings or changes location/settings. No-op on non-Android platforms.
 */
export async function updatePrayerWidgets(): Promise<void> {
  if (Platform.OS !== 'android') return;
  let data: WidgetData = EMPTY_WIDGET_DATA;
  try {
    data = computeWidgetData(await getTodayTimings());
  } catch {
    // render the placeholder if data can't be computed
  }

  // Update every light/dark variant; ones that aren't placed simply no-op.
  for (const widgetName of Object.keys(WIDGET_VARIANTS)) {
    await requestWidgetUpdate({
      widgetName,
      renderWidget: () => renderVariant(widgetName, data),
      widgetNotFound: () => {},
    }).catch(() => {});
  }
}
