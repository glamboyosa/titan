import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';

import { Screen } from '@/components/screen';
import { getActiveBlock, listAway } from '@/data/db';
import { dayPlan, toLocalDate } from '@/data/schedule';

const TodayScreen = () => {
  const db = useSQLiteContext();
  const [eyebrow, setEyebrow] = useState<string>();

  useEffect(() => {
    const load = async () => {
      const [block, away] = await Promise.all([getActiveBlock(db), listAway(db)]);
      if (!block) return;
      const plan = dayPlan(block, toLocalDate(new Date()), away);
      setEyebrow('week' in plan ? `${block.name} · Week ${plan.week} of ${block.weeks}` : block.name);
    };
    load();
  }, [db]);

  return <Screen eyebrow={eyebrow} title="Today" />;
};

export default TodayScreen;
