import React from 'react';
import {StyleSheet,View,type TextInputProps} from 'react-native';
import {Search} from 'lucide-react-native';
import {TextInput} from './app-text';
import {menuRadii,themed,useTheme,useThemedValue} from '../theme';

/** Native page search field. Callers own visibility, query/scope and gutters;
 * inputRef and trailing support focus and an optional explicit close control. */
export function PageSearch({label,hint,placeholder,value,onChangeText,editable=true,onFocus,onBlur,inputRef,trailing}:{label:string;hint?:string;placeholder:string;value:string;onChangeText:(value:string)=>void;editable?:boolean;onFocus?:TextInputProps['onFocus'];onBlur?:TextInputProps['onBlur'];inputRef?:React.Ref<React.ComponentRef<typeof TextInput>>;trailing?:React.ReactNode}){
 const {colors}=useTheme(),s=useThemedValue(sTheme);
 return <View testID="page-search" style={[s.frame,trailing?s.frameWithTrailing:undefined]}><Search size={18} color={colors.muted}/><TextInput ref={inputRef} typography="ui" accessibilityLabel={label} accessibilityHint={hint} placeholder={placeholder} placeholderTextColor={colors.muted} value={value} onChangeText={onChangeText} editable={editable} onFocus={onFocus} onBlur={onBlur} autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={s.input}/>{trailing}</View>;
}
const sTheme=themed(({colors})=>StyleSheet.create({
 frame:{flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:14,borderRadius:menuRadii.control,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface},
 frameWithTrailing:{paddingRight:4},
 input:{flex:1,minWidth:0,minHeight:48,paddingVertical:11,color:colors.foreground,fontSize:16,lineHeight:24,textAlignVertical:'center',includeFontPadding:false},
}));
