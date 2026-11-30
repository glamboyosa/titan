import { shareAsync } from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

export const canShareImage = true;

/**
 * Renders a view to a PNG and opens the share sheet with it. `onCaptured` runs before the sheet
 * opens, so a view trimmed for the image can go back to normal while the sheet is up.
 */
export const shareImage = async (view: RefObject<ComponentRef<typeof View> | null>, onCaptured?: () => void) => {
  const uri = await captureRef(view, { format: 'png', result: 'tmpfile' });
  onCaptured?.();
  await shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Share recap' });
};
