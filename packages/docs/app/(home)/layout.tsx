import { HomeExperience } from '@/components/home/HomeExperience'
import { LenisProvider } from '@/components/lenis-provider'

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div data-theme="dark" className="home-shell dark min-h-screen bg-[#0a0a0a] text-white">
      <LenisProvider>
        <HomeExperience>{children}</HomeExperience>
      </LenisProvider>
    </div>
  )
}
