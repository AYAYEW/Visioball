import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';

import { STORAGE_KEYS } from '../utils/storage';

export type ThemeColors = {
  bg: string;
  bgDeep: string;
  card: string;
  cardAlt: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  border: string;
  borderStrong: string;
  borderAccent: string;
  separator: string;
  gradStart: string;
  gradMid: string;
  gradEnd: string;
  handleBar: string;
  tickInactive: string;
  tickLabel: string;
  statusBarStyle: 'light-content' | 'dark-content';
  /** Outline and hard-shadow colour of the cartoon style. */
  ink: string;
};

// Cream background, black outlines, bright tiles (see src/ui/kit.tsx).
const light: ThemeColors = {
  bg: '#FFF4D6',
  bgDeep: '#FFF4D6',
  card: '#FFFFFF',
  cardAlt: '#FFFBEF',
  text: '#111111',
  textMuted: '#4A4335',
  textSubtle: '#6E6553',
  border: 'rgba(17,17,17,0.14)',
  borderStrong: '#111111',
  borderAccent: '#111111',
  separator: 'rgba(17,17,17,0.12)',
  gradStart: '#FFF4D6',
  gradMid: '#FFF4D6',
  gradEnd: '#FFF4D6',
  handleBar: 'rgba(17,17,17,0.25)',
  tickInactive: '#E9DDBA',
  tickLabel: '#6E6553',
  statusBarStyle: 'dark-content',
  ink: '#111111',
};

const dark: ThemeColors = {
  bg: '#2A2620',
  bgDeep: '#2A2620',
  card: '#3B362D',
  cardAlt: '#332F27',
  text: '#FFF4D6',
  textMuted: '#DDD3BA',
  textSubtle: '#B3A98F',
  border: 'rgba(255,244,214,0.16)',
  borderStrong: '#000000',
  borderAccent: '#000000',
  separator: 'rgba(255,244,214,0.14)',
  gradStart: '#2A2620',
  gradMid: '#2A2620',
  gradEnd: '#2A2620',
  handleBar: 'rgba(255,244,214,0.25)',
  tickInactive: '#4A4439',
  tickLabel: '#B3A98F',
  statusBarStyle: 'light-content',
  ink: '#000000',
};

type ThemeContextType = {
  isDark: boolean;
  resetTheme: () => void;
  theme: ThemeColors;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextType>({
  isDark: false,
  resetTheme: () => {},
  theme: light,
  toggleTheme: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEYS.THEME).then(saved => {
      if (saved === 'light') setIsDark(false);
      else if (saved === 'dark') setIsDark(true);
    });
  }, []);

  const toggleTheme = () =>
    setIsDark(prev => {
      const next = !prev;
      void AsyncStorage.setItem(STORAGE_KEYS.THEME, next ? 'dark' : 'light');
      return next;
    });

  const resetTheme = () => {
    setIsDark(false);
    void AsyncStorage.removeItem(STORAGE_KEYS.THEME);
  };

  return (
    <ThemeContext.Provider value={{ isDark, resetTheme, theme: isDark ? dark : light, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
