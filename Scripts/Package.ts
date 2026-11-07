import { Shell } from './Shell'

await Shell.run(['bun', 'Scripts/Build.ts', 'Release'])
await Shell.run(['bun', 'run', 'package'], Shell.path('Frontend'))
