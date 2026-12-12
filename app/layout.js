import './globals.css';

export const metadata = { title: 'Мои заметки к книгам' };

export default function RootLayout({ children }) {
  return (
    <html lang="ru">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Literata:opsz,wght@7..72,400;7..72,600&family=Amiri&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
