import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';

// react-native-view-shot needs html2canvas on web. The web build is only used for checks, so it
// leaves sharing out instead of adding that dependency.
export const canShareImage = false;

export const shareImage = async (_view: RefObject<ComponentRef<typeof View> | null>, _onCaptured?: () => void) => {
  throw new Error('Sharing the recap as an image is only available on the phone');
};
