import { createContext, useContext, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { colors, type Scheme } from '@/theme/tokens';

type Theme = { scheme: Scheme; colors: (typeof colors)[Scheme] };

const ThemeContext = createContext<Theme | null>(null);

/** Follows the system scheme unless `scheme` pins one, as the check-in screen does for its white page. */
export const ThemeProvider = ({ children, scheme: pinned }: { children: ReactNode; scheme?: Scheme }) => {
  const system: Scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const scheme = pinned ?? system;
  return (
    <ThemeContext.Provider value={{ scheme, colors: colors[scheme] }}>{children}</ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('useTheme must be used inside ThemeProvider');
  return theme;
};
