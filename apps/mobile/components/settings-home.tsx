import React,{useMemo,useState} from 'react';
import {Pressable,StyleSheet,View} from 'react-native';
import {Palette,Bell,Volume2,Smartphone,Wifi,Clock3,Settings,Database,Search,X,type LucideIcon} from 'lucide-react-native';
import {SettingsGroup,SettingsRow} from './section-ui';
import {PageSearch} from './page-search';
import {EmptyState} from './empty-state';
import {useTheme} from '../theme';
import {filterSettingsRoutes,type NavigationActionId,type SettingsGroupTitle} from '../navigation-catalog';

export {SETTINGS_PAGES} from '../settings-routes';

const SETTINGS_GROUPS:readonly SettingsGroupTitle[]=['Preferences','Conversation & tools','App & workstation'];

const SETTINGS_ICONS:Partial<Record<NavigationActionId,LucideIcon>>={
 Appearance:Palette,
 Notifications:Bell,
 Voice:Volume2,
 Schedules:Clock3,
 'Phone & location':Smartphone,
 Connection:Wifi,
 'Storage & cache':Database,
 'App & updates':Settings,
};

/** A navigation index only. Forms and permission actions belong to their page. */
export function SettingsHome({onOpen,readOnly}:{onOpen:(name:string)=>void;readOnly:boolean}){
 const {colors,preference}=useTheme();
 const [query,setQuery]=useState('');
 const appearance={system:'System',light:'Light',dark:'Dark'}[preference];
 const routes=useMemo(()=>filterSettingsRoutes(query,readOnly),[query,readOnly]);
 const grouped=useMemo(()=>SETTINGS_GROUPS
  .map(title=>({title,items:routes.filter(route=>route.group===title)}))
  .filter(group=>group.items.length>0),[routes]);
 const trimmed=query.trim();
 return <>
  <View testID="settings-search" style={styles.search}>
   <PageSearch
    label="Search settings"
    hint="Filter settings pages by name or topic"
    placeholder="Search settings…"
    value={query}
    onChangeText={setQuery}
    trailing={query?<Pressable accessibilityRole="button" accessibilityLabel="Clear settings search" onPress={()=>setQuery('')} style={styles.clear}><X size={20} color={colors.foreground}/></Pressable>:undefined}
   />
  </View>
  {grouped.length>0?grouped.map(group=>(
   <SettingsGroup key={group.title} title={group.title}>
    {group.items.map(route=>(
     <SettingsRow
      key={route.id}
      title={route.title}
      label={route.accessibilityLabel}
      icon={SETTINGS_ICONS[route.id]??Settings}
      value={route.id==='Appearance'?appearance:undefined}
      valuePlacement={route.id==='Appearance'?'trailing':'below'}
      onPress={()=>onOpen(route.id)}
     />
    ))}
   </SettingsGroup>
  )):<EmptyState icon={Search} title="No matching settings" description={trimmed?`Nothing matched “${trimmed}”. Try another setting name or topic.`:'Try another setting name or topic.'}/>}
 </>;
}

const styles=StyleSheet.create({
 search:{marginBottom:4},
 clear:{width:48,height:48,minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},
});
