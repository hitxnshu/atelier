import { Link } from 'react-router';
import { buttonClass } from '../design-system/Button';
import { EmptyState } from '../design-system/EmptyState';

export default function NotFound() {
  return (
    <EmptyState
      title="This page is blank"
      action={
        <Link to="/" className={buttonClass()}>
          Back to the start
        </Link>
      }
    >
      And not in the good way. The address may be wrong.
    </EmptyState>
  );
}
