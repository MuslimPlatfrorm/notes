
import { SessionProvider } from './ui';

import './globals.css';
import './reader.css';
export const metadata = {
  title: 'Переплёт — книги и заметки',
  description: 'Читайте книги, отмечайте цитаты и собирайте свои заметки.'
};

export default function RootLayout({ children }) {
  return <html lang="ru" suppressHydrationWarning>
    <body>
      <script dangerouslySetInnerHTML={{__html: "try{document.documentElement.dataset.theme=localStorage.getItem('reader.theme')||'light'}catch{}"}} />
      <SessionProvider>{children}</SessionProvider>
    </body>
  </html>;
}
