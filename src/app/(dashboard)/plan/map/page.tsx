import PeriodNav from "@/components/finance/period-nav";
import LifeMap from "@/components/plan/map/life-map";
import { Stack } from "@/components/ui/kit";
import { todayISO } from "@/lib/finance";
import { getMapGoals, getMapLiveSafe, getPlanMap } from "@/lib/plan-map-queries";

// The year as a mind map: career, money, college, health & lifestyle.
// Defaults to the coming plan year (2027) until a later year starts.
export default async function PlanMapPage({ searchParams }: PageProps<"/plan/map">) {
  const today = todayISO();
  const thisYear = Number(today.slice(0, 4));
  const param = Number((await searchParams).year);
  const year = Number.isInteger(param) && param >= 2000 && param <= 2200 ? param : Math.max(thisYear, 2027);

  const [map, { goals }, live] = await Promise.all([getPlanMap(year), getMapGoals(year), getMapLiveSafe(year, today)]);
  const { root: _root, ...template } = map.template;
  void _root;

  return (
    <Stack>
      <PeriodNav
        label={`${year} plan map`}
        prevHref={`/plan/map?year=${year - 1}`}
        nextHref={`/plan/map?year=${year + 1}`}
        currentHref="/plan/map"
        isCurrent={year === Math.max(thisYear, 2027)}
        currentLabel="Plan year"
      />
      <LifeMap
        year={year}
        initialTree={map.tree}
        initialData={map.data}
        template={template}
        goals={goals}
        live={live}
        available={map.available}
        currentMonth={year === thisYear ? Number(today.slice(5, 7)) : null}
      />
    </Stack>
  );
}
