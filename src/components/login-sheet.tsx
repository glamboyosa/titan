import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { decideNavigation } from '@/components/login-navigation';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { border, minTouch, space } from '@/theme/tokens';

/** One page of the login flow: its address, its HTML once loaded, and the fields of a form on it. */
export type LoginPage = { url: string; html?: string; form?: Record<string, string> };

type Props<T> = {
  title: string;
  /** The service's sign-in page; null keeps the sheet closed. */
  url: string | null;
  /** Returns what the app needs from a page (a code, a ticket, proof of sign-in), or null to keep going. */
  capture: (page: LoginPage) => T | null;
  /** Also hands back the fields of the page's forms, for services with no tokens to keep. */
  withForms?: boolean;
  /**
   * True for a page outside the sign-in flow, where a service may land after login instead of
   * returning to the consent page. The sheet goes back to `url` a couple of times, then offers Start over.
   */
  isDetour?: (url: string) => boolean;
  onCapture: (value: T) => void;
  onClose: () => void;
};

// Runs after every page load and hands the page back, for flows that put the result in the page body.
const reportPage = `window.ReactNativeWebView.postMessage(JSON.stringify({ url: location.href, html: document.documentElement.outerHTML }));`;

// Reports a form's fields as they change (typing or autofill) and on submit, so a script-driven
// submit that fires no submit event is still covered. It goes in both before and after load:
// Android runs the early injection from onPageStarted, which can land on the outgoing document.
// The flag keeps iOS, where both run on the same document, from listening twice.
const reportForms = `if (!window.titanReportsForms) { window.titanReportsForms = true; ['change', 'submit'].forEach(function (type) {
  document.addEventListener(type, function (event) {
    var target = event.target;
    var formElement = target instanceof HTMLFormElement ? target : target && target.form;
    if (!formElement) return;
    var form = {};
    new FormData(formElement).forEach(function (value, key) { if (typeof value === 'string') form[key] = value; });
    window.ReactNativeWebView.postMessage(JSON.stringify({ url: location.href, form: form }));
  }, true);
}); } true;`;

const isStringRecord = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' && value !== null && Object.values(value).every((field) => typeof field === 'string');

/**
 * Opens a service's own sign-in page and closes as soon as a page in the flow yields what
 * `capture` looks for. Navigations that yield it are stopped before they load, so a redirect to
 * a callback address or a one-time ticket never reaches the service's own app.
 */
export const LoginSheet = <T,>({ title, url, capture, withForms, isDetour, onCapture, onClose }: Props<T>) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const webView = useRef<ComponentRef<typeof WebView>>(null);
  const captured = useRef(false);
  const resumes = useRef(0);
  const [strayed, setStrayed] = useState(false);
  const [openedUrl, setOpenedUrl] = useState(url);

  // Each opening starts a new sign-in. Reset here, not in Modal's onShow: on iOS that fires after
  // the web view has already asked about its first load, which a stale flag would block.
  useEffect(() => {
    if (url === null) return;
    captured.current = false;
    resumes.current = 0;
  }, [url]);
  if (url !== openedUrl) {
    setOpenedUrl(url);
    setStrayed(false);
  }

  // Keeps the web view's sign-in session, so a signed-in user goes straight to the consent step.
  const startOver = () => {
    if (url) webView.current?.injectJavaScript(`window.location.replace(${JSON.stringify(url)}); true;`);
  };

  const onLoad = (pageUrl: string) => {
    // Host and path only: queries can carry codes and tickets.
    if (__DEV__) console.log(`[login ${title}] ${pageUrl.split(/[?#]/)[0]}`);
    if (!isDetour?.(pageUrl)) return;
    // A cookie-banner link before login and a dashboard landing after it are two detours; a third
    // likely means the service keeps sending the user away, so the choice goes to them.
    if (resumes.current >= 2) {
      setStrayed(true);
      return;
    }
    resumes.current += 1;
    startOver();
  };

  const check = (page: LoginPage) => {
    if (captured.current) return true;
    const value = capture(page);
    if (value === null) return false;
    captured.current = true;
    onCapture(value);
    return true;
  };

  const onMessage = (event: WebViewMessageEvent) => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      // A page's own scripts can post to the bridge too; anything that isn't ours is ignored.
      return;
    }
    const { url: pageUrl, html, form } = message ?? {};
    if (typeof pageUrl !== 'string') return;
    if (typeof html === 'string') check({ url: pageUrl, html });
    if (isStringRecord(form)) check({ url: pageUrl, form });
  };

  return (
    <Modal
      visible={url !== null}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.paper, paddingBottom: insets.bottom }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingLeft: space.lg,
            borderBottomWidth: border.heavy,
            borderColor: colors.ink,
          }}>
          <Text variant="display" size="sm">
            {title}
          </Text>
          <View style={{ flex: 1 }} />
          {strayed && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setStrayed(false);
                startOver();
              }}
              style={{ minHeight: minTouch + space.md, justifyContent: 'center', paddingHorizontal: space.lg }}>
              <Text variant="label" tone="ink">
                Start over
              </Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={{ minHeight: minTouch + space.md, justifyContent: 'center', paddingHorizontal: space.lg }}>
            <Text variant="label" tone="ink">
              Cancel
            </Text>
          </Pressable>
        </View>
        {url !== null && (
          <WebView
            ref={webView}
            source={{ uri: url }}
            // Each sign-in starts clean, so a session left from an earlier one can't skip the form.
            incognito
            injectedJavaScriptBeforeContentLoaded={withForms ? reportForms : undefined}
            injectedJavaScript={`${withForms ? reportForms : ''}${reportPage} true;`}
            onMessage={onMessage}
            // The library opens any URL outside its whitelist with Linking before asking the handler
            // below, so every URL is let through to `decideNavigation`, which blocks app links.
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={(request) =>
              decideNavigation(request.url, (pageUrl) => check({ url: pageUrl })) === 'load'
            }
            // Pages that open a new window (target=_blank) load in this view instead (Android; iOS does this already).
            setSupportMultipleWindows={false}
            onNavigationStateChange={(state) => check({ url: state.url })}
            onLoad={(event) => onLoad(event.nativeEvent.url)}
            style={{ flex: 1, backgroundColor: colors.paper }}
          />
        )}
      </View>
    </Modal>
  );
};
