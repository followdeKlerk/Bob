import React from 'react';
import {ScrollView} from 'react-native';

/** One bounded row inside the message bubble. Native scrolling keeps every
 * attachment mounted immediately, without a second card or gesture deck. */
export function AttachmentStrip({children}:{children:React.ReactNode}){
 return <ScrollView testID="attachment-strip" horizontal showsHorizontalScrollIndicator contentContainerStyle={{gap:8,alignItems:'flex-start'}} style={{maxWidth:'100%',flexGrow:0}}>{children}</ScrollView>;
}
