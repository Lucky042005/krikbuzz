'use client';
import { useState } from 'react';
import { useMatch } from '../lib/useMatch';
import { Scoreboard } from '../components/Scoreboard';
import { BallFeed } from '../components/BallFeed';
import { Predict, Chat, Ask } from '../components/Fan';
import { Alerts } from '../components/Alerts';
import { useSession, Account } from '../components/Account';
import { SiteHeader, type Tab } from '../components/SiteHeader';
import { Summaries } from '../components/Summaries';
import { Scorecard } from '../components/Scorecard';

const TABS: Tab[] = [['live', 'Live'], ['card', 'Scorecard'], ['feed', 'Commentary'], ['predict', 'Predictions'], ['board', 'Leaderboard'], ['chat', 'Chat'], ['ask', 'Ask the Match'], ['summary', 'Summaries']]
  .map(([id, label]) => ({ id, label }));

export default function Page() {
  const { feed, card, error, cardAt, offline } = useMatch();
  const [view, setView] = useState('live');
  const session = useSession();
  return <>
    <SiteHeader session={session} tabs={TABS} view={view} onView={setView} onLogin={() => setView('predict')} />
    <main>
      {error && <p className="panel error" role="alert">{error}. Retrying as updates arrive.</p>}
      {!card ? <div className="panel" role="status" aria-label="Loading match"><div className="sk big" /><div className="sk" /><div className="sk" /></div> : <>
        <Scoreboard card={card} status={feed.status} offline={offline} cardAt={cardAt} balls={feed.balls} />
        {view === 'live' && <>
          <section className="panel"><h2>Innings</h2>
            <ul className="cmp">{card.inningsList.map((i: any) => <li key={i.innings}><span>{i.battingTeam} <small className="muted">innings {i.innings}</small></span><b>{i.total}/{i.wickets} <small>({i.overs} ov)</small></b></li>)}</ul>
          </section>
          <h2 className="section">Latest commentary</h2>
          <BallFeed balls={feed.balls.slice(-5)} />
          <Alerts session={session} />
        </>}
        {view === 'card' && <Scorecard latest={card.inningsList} />}
        {view === 'feed' && <BallFeed balls={feed.balls} />}
        {(view === 'predict' || view === 'chat' || view === 'ask') && <Account session={session} />}
        {view === 'predict' && <Predict session={session} feed={feed} legal={card.legalBalls} part="predict" />}
        {view === 'board' && <Predict session={session} feed={feed} legal={card.legalBalls} part="board" />}
        {view === 'chat' && <Chat session={session} feed={feed} />}
        {view === 'ask' && <Ask session={session} />}
        {view === 'summary' && <Summaries innings={card.match.currentInnings} />}
      </>}
    </main>
  </>;
}
