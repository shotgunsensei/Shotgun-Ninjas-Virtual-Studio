"""Summarize Chrome timing samples without retaining raw browser trace records."""
import json, sys
from statistics import mean

data = json.load(open(sys.argv[1], encoding='utf-8'))
probe = data['result']
period = 1e6 * probe['stats']['lastQuantum'] / probe['rate']
report = {'sampleProbe': probe, 'periodUs': period, 'handlers': {}}
for name in ['RealtimeAudioDestinationHandler::Render', 'AudioWorkletHandler::Process',
             'AudioDestination::RequestRender','AudioOutputDevice::FireRenderCallback']:
    events = [row for row in data['events'] if row['name'] == name]
    if not events:
        raise ValueError('Missing trace events for ' + name)
    elapsed = sorted(e['dur'] for e in events)
    cpu = [e['tdur'] for e in events if 'tdur' in e]
    samples = dict(events=len(events), meanUs=mean(elapsed), maxUs=max(elapsed),
                   p95Us=elapsed[(len(elapsed)*95-1)//100],
                   threadCpuUs=sum(cpu) if len(cpu)==len(events) else None)
    if name == 'RealtimeAudioDestinationHandler::Render':
        samples.update(overQuantumBudget=sum(t > period for t in elapsed),
                       threadCpuFraction=mean(cpu)/period if len(cpu)==len(events) else None)
    report['handlers'][name] = samples
report['scope'] = ('Short Chrome trace of generated stereo hits including instrumentation and other graph nodes. '
                   'Realtime destination durations are compared to a quantum, not speaker deadlines. '
                   'Worklet timing includes the metronome and capture processor. Driver callbacks are batched.')
print(json.dumps(report,indent=2))
