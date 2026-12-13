import { HomeExperience } from '@/components/home/HomeExperience'

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div data-theme="dark" className="home-shell dark min-h-screen bg-[#0a0a0a] text-white">
      <HomeExperience>{children}</HomeExperience>
    </div>
  )
}
