import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file'
];

const APP_TAG = 'senal-nativa';
const BACKUP_PREFIX = 'Senal_Nativa_Perfil_';
const FILE_FIELDS = 'id,name,mimeType,modifiedTime,size,webViewLink,appProperties,trashed';
export const MAX_DRIVE_BACKUP_BYTES = 5 * 1024 * 1024;
const BACKUP_TOO_LARGE = 'El respaldo supera el límite de 5 MB de Google Drive.';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Cache the access token in memory only (never in localStorage or sessionStorage).
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get access token from Firebase Auth');
    }

    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error) {
    console.error('Sign in error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const logout = async () => {
  await auth.signOut();
  cachedAccessToken = null;
};

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
  trashed?: boolean;
}

export function isManagedDriveFile(file: DriveFileItem): boolean {
  return !file.trashed && file.appProperties?.app === APP_TAG &&
    ['application/json', 'text/plain'].includes(file.mimeType);
}

function isLegacyDriveBackup(file: DriveFileItem): boolean {
  return !file.trashed && file.mimeType === 'application/json' &&
    file.name.startsWith(BACKUP_PREFIX) && file.name.endsWith('.json');
}

export function buildDriveQuery(queryFilter = ''): string {
  const escaped = queryFilter.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `trashed = false and (appProperties has { key='app' and value='${APP_TAG}' } or (mimeType = 'application/json' and name contains '${BACKUP_PREFIX}'))` +
    (escaped ? ` and name contains '${escaped}'` : '');
}

export function checkDriveBackupSize(size: string | number | null | undefined): void {
  if (size != null && Number(size) > MAX_DRIVE_BACKUP_BYTES) throw new Error(BACKUP_TOO_LARGE);
}

export async function listDriveFiles(queryFilter = ''): Promise<DriveFileItem[]> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('AUTH_REQUIRED');
  }

  const params = new URLSearchParams({
    pageSize: '100',
    fields: `nextPageToken,files(${FILE_FIELDS})`,
    orderBy: 'modifiedTime desc',
    q: buildDriveQuery(queryFilter)
  });
  const files: DriveFileItem[] = [];
  do {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.status === 401 || res.status === 403) throw new Error('AUTH_REQUIRED');
    if (!res.ok) throw new Error(`Error al listar archivos de Google Drive (${res.status})`);
    const data: { files?: DriveFileItem[]; nextPageToken?: string } = await res.json();
    files.push(...(data.files || []).filter(file => isManagedDriveFile(file) || isLegacyDriveBackup(file)));
    if (!data.nextPageToken) break;
    params.set('pageToken', data.nextPageToken);
  } while (true);
  return files;
}

export async function createDriveFile(
  fileName: string,
  content: string,
  mimeType = 'application/json'
): Promise<DriveFileItem> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('AUTH_REQUIRED');
  }

  const metadata = {
    name: fileName,
    mimeType,
    appProperties: { app: APP_TAG },
    description: 'Exportado desde Señal Nativa: Aves en Acción - Parque Botánico Municipal Barón Carlos María Schuel'
  };
  if (mimeType === 'application/json') checkDriveBackupSize(new Blob([content]).size);

  const boundary = '-------314159265358979323846';
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const multipartBody =
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    delimiter +
    `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    content +
    closeDelimiter;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartBody
    }
  );

  if (res.status === 401 || res.status === 403) {
    throw new Error('AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Error al crear archivo en Google Drive (${res.status})`);
  }

  return await res.json();
}

export async function updateDriveFileContent(
  fileId: string,
  content: string,
  mimeType = 'application/json'
): Promise<DriveFileItem> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('AUTH_REQUIRED');
  }
  await getAppFile(fileId, token);
  if (mimeType === 'application/json') checkDriveBackupSize(new Blob([content]).size);
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&fields=id,name,mimeType,modifiedTime,webViewLink`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `${mimeType}; charset=UTF-8`
      },
      body: content
    }
  );

  if (res.status === 401 || res.status === 403) {
    throw new Error('AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Error al actualizar el archivo en Google Drive (${res.status})`);
  }

  return await res.json();
}

async function getAppFile(fileId: string, token: string, allowLegacy = false): Promise<DriveFileItem> {
  const metadata = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=${FILE_FIELDS}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (metadata.status === 401 || metadata.status === 403) throw new Error('AUTH_REQUIRED');
  if (!metadata.ok) throw new Error('No se pudo verificar el archivo de Google Drive.');
  const file: DriveFileItem = await metadata.json();
  if (!isManagedDriveFile(file) && !(allowLegacy && isLegacyDriveBackup(file))) {
    throw new Error('El archivo no pertenece a Señal Nativa.');
  }
  return file;
}

export async function readDriveBackup(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let bytes = 0;
  let result = '';
  try {
    checkDriveBackupSize(response.headers.get('Content-Length'));
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return result + decoder.decode();
      bytes += value.byteLength;
      checkDriveBackupSize(bytes);
      result += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function getDriveFileContent(fileId: string): Promise<string> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('AUTH_REQUIRED');
  }
  const file = await getAppFile(fileId, token, true);
  if (file.mimeType !== 'application/json') throw new Error('El archivo no es un respaldo JSON.');
  checkDriveBackupSize(file.size);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Error al descargar el archivo de Google Drive (${res.status})`);
  }

  return readDriveBackup(res);
}

export async function deleteDriveFile(fileId: string): Promise<void> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('AUTH_REQUIRED');
  }
  await getAppFile(fileId, token);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Error al eliminar el archivo de Google Drive (${res.status})`);
  }
}
