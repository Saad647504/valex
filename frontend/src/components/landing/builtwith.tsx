'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { SiNextdotjs, SiTypescript, SiNodedotjs, SiSocketdotio, SiPostgresql, SiPrisma } from 'react-icons/si';

const TECHS = [
  { name: 'Next.js', Icon: SiNextdotjs },
  { name: 'TypeScript', Icon: SiTypescript },
  { name: 'Node.js / Express', Icon: SiNodedotjs },
  { name: 'Socket.IO', Icon: SiSocketdotio },
  { name: 'PostgreSQL', Icon: SiPostgresql },
  { name: 'Prisma', Icon: SiPrisma },
];

export default function BuiltWith() {
  const shouldReduceMotion = useReducedMotion();
  return (
    <section id="built-with" className="bg-page1-bg px-6 py-20 md:py-28">
      <div className="mx-auto max-w-4xl text-center">
        <h2 className="font-heading text-2xl font-extrabold tracking-tight text-page1-ink md:text-4xl">Built with</h2>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-12 gap-y-8">
          {TECHS.map(({ name, Icon }, i) => (
            <motion.div
              key={name}
              className="group flex flex-col items-center gap-2"
              initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.4 }}
              transition={{ duration: 0.4, delay: i * 0.08 }}
            >
              <Icon className="h-8 w-8 text-page1-muted motion-safe:transition-colors motion-safe:duration-150 group-hover:text-page1-ink" />
              <span className="text-xs font-medium text-page1-muted motion-safe:transition-colors motion-safe:duration-150 group-hover:text-page1-ink">
                {name}
              </span>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
