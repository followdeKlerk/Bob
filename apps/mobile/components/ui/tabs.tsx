import * as TabsPrimitive from '@rn-primitives/tabs';
import React from 'react';
import {StyleSheet} from 'react-native';
import {themed, useThemedValue} from '../../theme';
import {TextStyleContext} from './text-style-context';

const tabsStylesTheme = themed(({colors}) =>
  StyleSheet.create({
    root: {flexDirection: 'column', gap: 8},
    list: {
      backgroundColor: colors.surface,
      height: 36,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      padding: 3,
      marginRight: 'auto',
    },
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: 'transparent',
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    triggerActive: {
      backgroundColor: colors.background,
      borderColor: colors.border,
    },
    triggerDisabled: {opacity: 0.5},
    triggerText: {
      color: colors.muted,
      fontSize: 13,
      lineHeight: 20,
      fontWeight: '500',
    },
    triggerTextActive: {
      color: colors.foreground,
    },
  }),
);

function Tabs({
  className: _className,
  style,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root> & {className?: string}) {
  const styles = useThemedValue(tabsStylesTheme);
  return <TabsPrimitive.Root {...props} style={[styles.root, style]} />;
}

function TabsList({
  className: _className,
  style,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & {className?: string}) {
  const styles = useThemedValue(tabsStylesTheme);
  return <TabsPrimitive.List {...props} style={[styles.list, style]} />;
}

function TabsTrigger({
  className: _className,
  style,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> & {className?: string}) {
  const {value} = TabsPrimitive.useRootContext();
  const styles = useThemedValue(tabsStylesTheme);
  const selected = props.value === value;
  const baseStyle = [
    styles.trigger,
    selected && styles.triggerActive,
    props.disabled && styles.triggerDisabled,
  ];
  return (
    <TextStyleContext.Provider
      value={selected ? [styles.triggerText, styles.triggerTextActive] : styles.triggerText}>
      <TabsPrimitive.Trigger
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

function TabsContent({
  className: _className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content> & {className?: string}) {
  return <TabsPrimitive.Content {...props} />;
}

export {Tabs, TabsContent, TabsList, TabsTrigger};
