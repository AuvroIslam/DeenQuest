import React from 'react';
import { Platform } from 'react-native';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { getTodayTimings } from '../lib/prayer-service';
import { AllSalahWidget } from './AllSalahWidget';
import { NextSalahWidget } from './NextSalahWidget';
import { computeWidgetData, EMPTY_WIDGET_DATA, WidgetData } from './widgetData';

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

  await requestWidgetUpdate({
    widgetName: 'NextSalah',
    renderWidget: () => <NextSalahWidget data={data} />,
    widgetNotFound: () => {},
  }).catch(() => {});

  await requestWidgetUpdate({
    widgetName: 'AllSalah',
    renderWidget: () => <AllSalahWidget data={data} />,
    widgetNotFound: () => {},
  }).catch(() => {});
}
