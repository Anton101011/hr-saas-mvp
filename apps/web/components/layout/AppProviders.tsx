'use client';
import '@ant-design/v5-patch-for-react-19';
import { App, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import ptBR from 'antd/locale/pt_BR';
import dayjs from 'dayjs';
import { usePathname } from 'next/navigation';
import 'dayjs/locale/zh-cn';
import 'dayjs/locale/pt-br';
import { LocaleProvider, useLocale } from '../i18n/LocaleProvider';
import { WorkspaceSessionProvider } from './WorkspaceSession';
import { AdminLayout } from './AdminLayout';
export function AppProviders({children}:{children:React.ReactNode}){
 return <LocaleProvider><LocalizedProviders>{children}</LocalizedProviders></LocaleProvider>;
}

function LocalizedProviders({children}:{children:React.ReactNode}){
 const {locale}=useLocale();
 // The hub kiosk runs on a shared tablet without a user session; it authenticates with its own device token.
 const kiosk=usePathname()?.startsWith('/kiosk')??false;
 dayjs.locale(locale==='pt-BR'?'pt-br':'zh-cn');
 return <ConfigProvider locale={locale==='pt-BR'?ptBR:zhCN} theme={{token:{colorPrimary:'#5550e8',colorBgLayout:'#f5f7fc',borderRadius:10,fontFamily:'Inter, -apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, sans-serif'},components:{Layout:{headerBg:'#fff',siderBg:'#fff'},Menu:{itemHeight:44,itemSelectedBg:'#eeedff',itemSelectedColor:'#5145d9'}}}}><App>{kiosk?children:<WorkspaceSessionProvider><AdminLayout>{children}</AdminLayout></WorkspaceSessionProvider>}</App></ConfigProvider>;
}
