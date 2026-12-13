const legacyDomain = 'users.notes-site.app';
export const isLegacy = email => email?.toLowerCase().endsWith('@' + legacyDomain);
export function passwordIssue(current,password,repeat){
  if(!current)return 'Введите текущий пароль.';
  if(!password||password.length<8)return 'Новый пароль должен содержать не менее 8 символов.';
  if(current===password)return 'Выберите другой пароль.';
  if(password!==repeat)return 'Пароли не совпадают.';
  return '';
}
export function accountName(user) {
  const preferred=user?.user_metadata?.display_name;
  if(typeof preferred==='string'&&preferred.trim())return preferred.trim().slice(0,32);
  const name = user?.user_metadata?.nickname;
  return typeof name === 'string' && name.trim() ? name.trim() :
    isLegacy(user?.email) ? user.email.split('@')[0] : 'Профиль';
}

export function credentials(raw, password, signup) {
  const login = raw.trim().toLowerCase();
  const legacy = !signup && /^[a-z0-9_]{3,20}$/.test(login);
  if (!legacy && (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(login) || login.length > 254 || isLegacy(login))) {
    return {field:'login', message:signup ? 'Укажите адрес почты, например name@mail.ru.' :
      login.includes('@') ? 'Проверьте адрес почты.' : 'Введите почту или прежний никнейм из 3–20 латинских букв, цифр и знаков _.'};
  }
  if (!password || (signup && password.length < 8)) {
    return {field:'password', message:signup ? 'Придумайте пароль из 8 или более символов.' : 'Введите пароль.'};
  }
  return {email:legacy ? login+'@'+legacyDomain : login, password};
}

export async function authenticate(auth, input, signup, redirect) {
  const {email,password} = input;
  const {data,error} = signup
    ? await auth.signUp({email,password,options:{emailRedirectTo:redirect}})
    : await auth.signInWithPassword({email,password});
  if (error) throw error;
  if (data?.session) return 'signed-in';
  if (signup && data?.user) return 'confirm';
  throw Error('missing_session');
}

export function authMessage(error, legacy=false) {
  const code = error?.code;
  const message = error?.message || '';
  if (error?.status===429 || /rate_limit/.test(code)) return 'Слишком много попыток. Подождите несколько минут и попробуйте снова.';
  if (code==='invalid_credentials' || /invalid login/i.test(message)) return 'Не удалось войти. Проверьте почту или никнейм и пароль. Если у вас ещё нет аккаунта, выберите «Регистрация».';
  if (code==='email_not_confirmed' || /email not confirmed/i.test(message)) return legacy ?
    'Для старого аккаунта требуется подтверждение. Обратитесь к владельцу библиотеки.' : 'Сначала подтвердите почту по ссылке из письма.';
  if (['user_already_exists','email_exists'].includes(code) || /already registered/i.test(message)) return 'Если у вас уже есть аккаунт, выберите «Вход» и введите пароль.';
  if (code==='weak_password' || /password should/i.test(message)) return 'Выберите более длинный пароль с буквами разного регистра, цифрами и специальными знаками.';
  if (code==='email_address_invalid') return 'Сервис не принимает этот адрес. Проверьте почту или укажите другой адрес.';
  if (code==='email_address_not_authorized') return 'Сервис пока не отправляет письма на этот адрес. Владельцу сайта нужно настроить отправку почты в Supabase.';
  if (['signup_disabled','email_provider_disabled'].includes(code)) return 'Регистрация по почте отключена в настройках сайта. Обратитесь к владельцу библиотеки.';
  if (code==='captcha_failed') return 'Не удалось пройти проверку защиты от спама. Обратитесь к владельцу библиотеки.';
  if (/fetch|network|timeout/i.test(message) || error?.status===0) return 'Нет связи с сервисом. Проверьте подключение и повторите попытку.';
  return 'Сервис аккаунтов не смог выполнить запрос. Попробуйте позже или обратитесь к владельцу библиотеки.';
}
