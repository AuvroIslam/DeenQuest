import React from 'react';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { getTodayTimings } from '../lib/prayer-service';
import { AllSalahWidget } from './AllSalahWidget';
import { NextSalahWidget } from './NextSalahWidget';
import { computeWidgetData, EMPTY_WIDGET_DATA, WidgetData } from './widgetData';

/**
 * Headless handler invoked by Android for every widget lifecycle event
 * (added / periodic update / resized / click). It has no React context, so it
 * reads prayer data straight from storage/network and renders the widget tree.
 */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const name = props.widgetInfo.widgetName;

  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED': {
      let data: WidgetData = EMPTY_WIDGET_DATA;
      try {
        data = computeWidgetData(await getTodayTimings());
      } catch {
        // fall back to the "open app" placeholder
      }
      if (name === 'NextSalah') props.renderWidget(<NextSalahWidget data={data} />);
      else props.renderWidget(<AllSalahWidget data={data} />);
      break;
    }
    // clickAction="OPEN_APP" launches the app automatically; nothing to do here.
    case 'WIDGET_CLICK':
    case 'WIDGET_DELETED':
    default:
      break;
  }
}
