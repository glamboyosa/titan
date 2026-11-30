import { shareAsync } from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

export const canShareImage = true;

/** Renders a view to a PNG and opens the share sheet with it. */
export const shareImage = async (view: RefObject<ComponentRef<typeof View> | null>) => {
  const uri = await captureRef(view, { format: 'png', result: 'tmpfile' });
  await shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Share recap' });
};
