import * as React from 'react';
import type {StyleProp, TextStyle} from 'react-native';

export const TextStyleContext = React.createContext<StyleProp<TextStyle>>(undefined);
