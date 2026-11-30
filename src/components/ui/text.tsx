import { Text as RNText, type TextProps } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fonts } from '@/theme/tokens';

const displaySizes = { xl: 56, lg: 40, md: 28, sm: 22 } as const;

type Tone = 'ink' | 'muted' | 'run' | 'onAccent';

type Props = TextProps & {
  variant?: 'display' | 'label' | 'body' | 'bodyStrong';
  size?: keyof typeof displaySizes;
  tone?: Tone;
  /** Fixed-width digits so changing numbers (weights, timers) don't shift the layout. */
  numeric?: boolean;
};

export const Text = ({ variant = 'body', size = 'md', tone, numeric, style, ...rest }: Props) => {
  const { colors } = useTheme();
  const color = colors[tone ?? (variant === 'label' ? 'muted' : 'ink')];

  const variantStyle =
    variant === 'display'
      ? {
          fontFamily: fonts.display,
          fontSize: displaySizes[size],
          // iOS clips glyphs that rise above the line box, and Anton's caps are taller than its
          // em, so the line box gets room for them and a negative margin keeps the tight stack.
          lineHeight: Math.round(displaySizes[size] * 1.25),
          marginVertical: -Math.round(displaySizes[size] * 0.11),
          textTransform: 'uppercase' as const,
        }
      : variant === 'label'
        ? {
            fontFamily: fonts.label,
            fontSize: 12,
            lineHeight: 16,
            letterSpacing: 1.2,
            textTransform: 'uppercase' as const,
          }
        : {
            fontFamily: variant === 'bodyStrong' ? fonts.bodyStrong : fonts.body,
            fontSize: 16,
            lineHeight: 22,
          };

  return (
    <RNText
      style={[variantStyle, { color }, numeric && { fontVariant: ['tabular-nums'] }, style]}
      {...rest}
    />
  );
};
