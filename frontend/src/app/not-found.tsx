import Link from 'next/link';
import '@/valexapp/styles/index.css';

export default function NotFound() {
  return (
    <div className="nf">
      <p className="nf-logo">VALEX</p>
      <h1>This page doesn&rsquo;t exist.</h1>
      <p>Check the address, or go back to the desk.</p>
      <Link className="btn" href="/">
        Back to the desk
      </Link>
    </div>
  );
}
