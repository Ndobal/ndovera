import React from 'react';
import AdminLibrary from './AdminLibrary';
import StudentLibrary from './StudentLibrary';
import { LIBRARY_MANAGERS } from './libraryService';

// The school library: the desk for those who run it, the shelf and "my books" for everyone else.
export default function LibraryTab({ user }) {
  const role = String(user?.role || '').toLowerCase();
  return LIBRARY_MANAGERS.includes(role) ? <AdminLibrary /> : <StudentLibrary user={user} />;
}
