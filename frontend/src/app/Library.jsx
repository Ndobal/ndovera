import React from 'react';
import { useParams } from 'react-router-dom';
import CommandPageShell from '../shared/components/CommandPageShell';
import LibraryTab from '../features/library';

export default function Library(props) {
  const params = useParams();
  const role = params && params.role ? params.role : (props.user && props.user.role) || 'student';
  const user = props.user || { id: 'guest', schoolId: 'school-001', aura: 0, role };

  return (
    <CommandPageShell
      section="Knowledge Grid"
      title="Library"
      description="The school library: find a book, see the books you have out and when they are due."
      chips={[
        { label: 'Books', accent: 'accent-indigo' },
        { label: 'On loan', accent: 'accent-emerald' },
        { label: 'Due back', accent: 'accent-amber' },
      ]}
    >
      <div className="mt-6">
        <LibraryTab user={user} />
      </div>
    </CommandPageShell>
  );
}
