import { notFound } from 'next/navigation';
import CalibrateClient from './calibrateclient';

export const metadata = {
  robots: { index: false, follow: false },
};

// Not linked anywhere in the app's nav - only reachable by whoever has this
// exact URL with the right key, same idea as a hidden staging tool. The
// key has no security value beyond "not stumbled into by accident"; this
// page doesn't touch any data, it just renders a static reference photo.
const CALIBRATE_KEY = 'laptop-corners-2026';

export default function ScreenCalibratePage({
  searchParams,
}: {
  searchParams: { key?: string };
}) {
  if (searchParams.key !== CALIBRATE_KEY) {
    notFound();
  }

  return <CalibrateClient />;
}
