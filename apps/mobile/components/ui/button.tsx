import React from 'react';
import {Pressable, StyleSheet, type TextStyle} from 'react-native';
import {menuRadii, themed, useThemedValue} from '../../theme';
import {TouchTarget} from '../touch-target';
import {TextStyleContext} from './text-style-context';

type Variant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
type Size = 'default' | 'sm' | 'lg' | 'icon';

type ButtonProps = React.ComponentProps<typeof Pressable> &
  React.RefAttributes<typeof Pressable> & {
    variant?: Variant;
    size?: Size;
    className?: string;
  };

const buttonStylesTheme = themed(({colors}) =>
  StyleSheet.create({
    base: {
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderRadius: menuRadii.control,
    },
    disabled: {opacity: 0.5},
    variant_default: {backgroundColor: colors.accent},
    variant_destructive: {backgroundColor: colors.destructive},
    variant_outline: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.background,
    },
    variant_secondary: {backgroundColor: colors.surface},
    variant_ghost: {},
    variant_link: {},
    size_default: {minHeight: 48, paddingHorizontal: 14, paddingVertical: 7},
    size_sm: {minHeight: 48, gap: 6, paddingHorizontal: 11, paddingVertical: 7},
    size_lg: {minHeight: 48, paddingHorizontal: 21, paddingVertical: 11},
    size_icon: {height: 48, width: 48, minHeight: 48, minWidth: 48, borderRadius: 24},
  }),
);

const buttonTextTheme = themed(({colors}): Record<Variant, TextStyle> => ({
  default: {color: colors.onAccent, fontSize: 13, lineHeight: 20, fontWeight: '500'},
  destructive: {color: colors.foreground, fontSize: 13, lineHeight: 20, fontWeight: '500'},
  outline: {color: colors.foreground, fontSize: 13, lineHeight: 20, fontWeight: '500'},
  secondary: {color: colors.foreground, fontSize: 13, lineHeight: 20, fontWeight: '500'},
  ghost: {color: colors.foreground, fontSize: 13, lineHeight: 20, fontWeight: '500'},
  link: {color: colors.accent, fontSize: 13, lineHeight: 20, fontWeight: '500'},
}));

function Button({
  className: _className,
  variant = 'default',
  size = 'default',
  style,
  ...props
}: ButtonProps) {
  const styles = useThemedValue(buttonStylesTheme);
  const textStyles = useThemedValue(buttonTextTheme);
  const baseStyle = [
    styles.base,
    styles[`variant_${variant}`],
    styles[`size_${size}`],
    props.disabled && styles.disabled,
  ];
  return (
    <TextStyleContext.Provider value={textStyles[variant]}>
      <TouchTarget
        role="button"
        {...props}
        style={
          typeof style === 'function'
            ? state => [...baseStyle, style(state)]
            : [...baseStyle, style]
        }
      />
    </TextStyleContext.Provider>
  );
}

export {Button};
export type {ButtonProps};
