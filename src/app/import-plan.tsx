import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { deliverImport, isSheetListening } from '@/ai/handoff';
import { parseImportParams } from '@/ai/shortcut';

/**
 * `titan://import-plan?result=…`: where the iPhone Shortcut sends ChatGPT's reply. It hands the
 * plan to the New block sheet, back to the open one or into a fresh one, and shows nothing itself.
 */
const ImportPlan = () => {
  // The params object can change identity between renders; the link itself is what matters.
  const link = JSON.stringify(useLocalSearchParams<Record<string, string | string[]>>());

  useEffect(() => {
    deliverImport(parseImportParams(JSON.parse(link)));
    if (isSheetListening() && router.canGoBack()) router.back();
    else router.replace('/new-block');
  }, [link]);

  return null;
};

export default ImportPlan;
