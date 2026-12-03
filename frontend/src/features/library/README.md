# School library

The physical library of one school (backend: `frontend/backend/src/schoolLibrary.ts`, routes `/api/school-library/*`).

- `AdminLibrary.jsx` — the desk (librarian, Owner, HoS, admin, ICT): books (add, change, archive; the same ISBN adds copies), lend to the school's own students and staff (3 books each, none while one is overdue), books out and overdue, returns (good, damaged or lost, with a charge), unpaid charges, and the report.
- `StudentLibrary.jsx` — students, staff and parents: the shelf (search), the books on loan (a parent sees their children's) and unpaid charges.
- `LibraryTab.jsx` — chooses between them by role (`LIBRARY_MANAGERS` in `libraryService.js`, the same list the server checks).

Every list is bounded and read by index (see `test/school-library.test.mjs`).
