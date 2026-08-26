import { Platform } from 'react-native';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { loadLanguage } from '../lib/i18n';
import { getTodayTimings } from '../lib/prayer-service';
import { computeWidgetData, emptyWidgetData, WidgetData } from './widgetData';
import { renderVariant, WIDGET_VARIANTS } from './widgetTaskHandler';

/**
 * Push fresh prayer data to any placed widgets. Called after the app fetches
 * new timings or changes location/settings. No-op on non-Android platforms.
 */
export async function updatePrayerWidgets(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const lang = await loadLanguage().catch(() => 'en' as const);
  let data: WidgetData = emptyWidgetData(lang);
  try {
    data = computeWidgetData(await getTodayTimings(), new Date(), lang);
  } catch {
    // render the placeholder if data can't be computed
  }

  // Update every light/dark variant; ones that aren't placed simply no-op.
  for (const widgetName of Object.keys(WIDGET_VARIANTS)) {
    await requestWidgetUpdate({
      widgetName,
      // The callback fires once per placed widget, each with its own size —
      // two copies of the same widget at different sizes get different layouts.
      renderWidget: (info) => renderVariant(widgetName, data, info.height),
      widgetNotFound: () => {},
    }).catch(() => {});
  }
}
