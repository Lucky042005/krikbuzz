export type State = { innings: number; legal: number; wickets: number; striker: number; other: number; done?: boolean };
export const start = (innings = 1): State => ({ innings, legal: 0, wickets: 0, striker: 1, other: 2 });
export const overs = (legal: number) => `${Math.floor(legal / 6)}.${legal % 6}`;

export function nextBall(prev: State, rand = Math.random) {
  const s = prev.done || prev.wickets >= 10 || prev.legal >= 120 ? start(prev.innings + 1) : { ...prev };
  const r = rand();
  const extraType = r < 0.04 ? 'wide' : r < 0.06 ? 'noball' : null;
  const isWicket = !extraType && r > 0.95;
  const runs = isWicket || extraType === 'wide' ? 0 : [0, 0, 0, 1, 1, 1, 2, 3, 4, 6][Math.floor(rand() * 10)];
  const ball = {
    innings: s.innings, over: Math.floor(s.legal / 6), ballNumber: (s.legal % 6) + 1,
    runs, extras: extraType ? 1 : 0, extraType, isLegal: !extraType, isWicket,
    batter: s.striker, bowler: (Math.floor(s.legal / 6) % 5) + 1,
  };
  if (ball.isLegal) s.legal++;
  if (isWicket) { s.wickets++; s.striker = s.wickets + 2; }
  if (runs % 2) [s.striker, s.other] = [s.other, s.striker];
  if (ball.isLegal && s.legal % 6 === 0) [s.striker, s.other] = [s.other, s.striker];
  return { ball, state: s };
}

export type Ball = ReturnType<typeof nextBall>['ball'];
export function scorecard(balls: Ball[]) {
  let total = 0, wickets = 0, legal = 0, extras = 0;
  for (const b of balls) { total += b.runs + b.extras; extras += b.extras; wickets += +b.isWicket; legal += +b.isLegal; }
  return { total, wickets, extras, legalBalls: legal, overs: overs(legal), runRate: legal ? +((total * 6) / legal).toFixed(2) : 0 };
}
