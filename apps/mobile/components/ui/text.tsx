import {Slot} from '@rn-primitives/slot';
import * as React from 'react';
import {StyleSheet, type Role} from 'react-native';
import {themed, useThemedValue} from '../../theme';
import {Text as RNText} from '../app-text';
import {TextStyleContext} from './text-style-context';

type TextVariant =
  | 'default'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'p'
  | 'blockquote'
  | 'code'
  | 'lead'
  | 'large'
  | 'small'
  | 'muted';

const ROLE: Partial<Record<TextVariant, Role>> = {
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
};

const ARIA_LEVEL: Partial<Record<TextVariant, string>> = {
  h1: '1',
  h2: '2',
  h3: '3',
  h4: '4',
};

const textStylesTheme = themed(({colors}) =>
  StyleSheet.create({
    base: {color: colors.foreground, fontSize: 15, lineHeight: 24},
    default: {},
    h1: {textAlign: 'center', fontSize: 35, lineHeight: 40, fontWeight: '800', letterSpacing: -0.5},
    h2: {borderBottomWidth: 1, borderColor: colors.border, paddingBottom: 8, fontSize: 29, lineHeight: 36, fontWeight: '600', letterSpacing: -0.4},
    h3: {fontSize: 23, lineHeight: 32, fontWeight: '600', letterSpacing: -0.3},
    h4: {fontSize: 19, lineHeight: 28, fontWeight: '600', letterSpacing: -0.2},
    p: {marginTop: 12, lineHeight: 28},
    blockquote: {marginTop: 16, borderLeftWidth: 2, paddingLeft: 12, fontStyle: 'italic'},
    code: {backgroundColor: colors.surface, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 2, fontSize: 13, lineHeight: 20, fontWeight: '600'},
    lead: {color: colors.muted, fontSize: 19, lineHeight: 28},
    large: {fontSize: 17, lineHeight: 28, fontWeight: '600'},
    small: {fontSize: 13, lineHeight: 16, fontWeight: '500'},
    muted: {color: colors.muted, fontSize: 13, lineHeight: 20},
  }),
);

const TextClassContext = React.createContext<string | undefined>(undefined);

function Text({
  className: _className,
  asChild = false,
  variant = 'default',
  style,
  ...props
}: React.ComponentProps<typeof RNText> &
  React.RefAttributes<typeof RNText> & {
    variant?: TextVariant;
    asChild?: boolean;
    className?: string;
  }) {
  const inheritedStyle = React.useContext(TextStyleContext);
  const styles = useThemedValue(textStylesTheme);
  const Component = asChild ? Slot : RNText;
  return (
    <Component
      typography={variant === 'code' ? 'mono' : 'ui'}
      role={variant ? ROLE[variant] : undefined}
      aria-level={variant ? ARIA_LEVEL[variant] : undefined}
      {...props}
      style={[styles.base, styles[variant], inheritedStyle, style]}
    />
  );
}

export {Text, TextClassContext, TextStyleContext};
