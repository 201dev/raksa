import { useState } from "react";
import { Dialog } from "radix-ui";
import {
  Box,
  CalendarDays,
  CircleHelp,
  RotateCcw,
  X,
  SlidersHorizontal,
  Laptop,
  CheckCircle2,
  TriangleAlert,
  CircleDollarSign,
  Wallet,
  Target,
  PackageOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import reza from "../assets/reza/06-Reza-Menyelidiki.svg";
import { budget, checkMargin } from "../shared/domain/margin";

// Hanya data yang terlihat oleh pemilik dalam simulasi lokal.
const order = { price: 10000000, deposit: 2000000, minimumBps: 600 };
const { maxCost, balance } = budget(order);
const initialCost = 9300000;
const currency = new Intl.NumberFormat("id-ID");
const money = (amount: number) => "Rp" + currency.format(amount);
const summary = [
  { name: "Harga jual", value: order.price, Icon: CircleDollarSign },
  { name: "DP terkonfirmasi", value: order.deposit, Icon: Wallet },
  { name: "Batas HPP", value: maxCost, Icon: Target },
];

function Guide() {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button>
          <CircleHelp size={19} />
          Panduan
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40" />
        <Dialog.Content className="fixed top-1/2 left-1/2 w-[min(90%,420px)] -translate-1/2 rounded-3xl bg-white p-7 shadow-lg">
          <Dialog.Title className="text-xl font-bold">
            Ringkasan hitungan margin
          </Dialog.Title>
          <Dialog.Description className="my-5 leading-7">
            HPP mencakup harga unit, ongkir, lisensi tambahan, dan biaya lain.
            DP hanya mengurangi sisa tagihan pembeli, sedangkan target margin
            tetap dihitung dari harga jual penuh.
          </Dialog.Description>
          <p className="text-sm text-muted">
            Perubahan pada kalkulator ini hanya untuk simulasi cepat sebelum
            memutuskan penawaran dealer.
          </p>
          <Dialog.Close asChild>
            <Button className="absolute right-2 top-2" aria-label="Tutup">
              <X size={18} />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Calculator() {
  const [cost, setCost] = useState(initialCost);
  const { delta, reason } = checkMargin(order, cost);
  const ok = reason === "MARGIN_OK";
  const margin = ((order.price - cost) * 100) / order.price;
  return (
    <section className="panel">
      <div className="flex items-center justify-between gap-2">
        <h2>
          <SlidersHorizontal />
          Simulasi margin
        </h2>
        <Button className="text-pine" onClick={() => setCost(initialCost)}>
          <RotateCcw size={15} />
          Reset
        </Button>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-1">
        <label htmlFor="cost">Total HPP</label>
        <output htmlFor="cost" className="text-2xl font-extrabold">
          {money(cost)}
        </output>
      </div>
      <input
        id="cost"
        type="range"
        className="my-1 h-9 w-full cursor-pointer accent-pine"
        min="8000000"
        max="10500000"
        step="50000"
        value={cost}
        aria-valuetext={money(cost)}
        onChange={(e) => setCost(e.currentTarget.valueAsNumber)}
      />
      <div className="flex justify-between text-xs text-muted">
        <span>Rp8 juta</span>
        <span>Rp10,5 juta</span>
      </div>
      <div
        role="status"
        className={
          "mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5 " +
          (ok ? "bg-[#e6f5eb] text-pine" : "bg-orange-50 text-orange-900")
        }
      >
        <div>
          <strong className="flex items-center gap-2">
            {ok ? <CheckCircle2 size={19} /> : <TriangleAlert size={19} />}
            {ok ? "Margin memenuhi target" : "Margin di bawah target"}
          </strong>
          <p className="mt-1 text-sm">
            {delta === 0
              ? "Tepat di batas HPP"
              : money(Math.abs(delta)) +
                (ok ? " di bawah batas HPP" : " di atas batas HPP")}
          </p>
        </div>
        <b className="text-3xl">{margin.toLocaleString("id-ID")}%</b>
      </div>
    </section>
  );
}

export default function Order() {
  return (
    <>
      <header className="border-b border-black/7 bg-white">
        <div className="wrap flex h-19 items-center gap-1 sm:gap-3">
          <div className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-pine">
            <Box size={36} className="rounded-xl bg-pine p-1.5 text-white" />
            Raksa
          </div>
          <span className="ml-auto whitespace-nowrap rounded-full bg-[#eef6ef] px-3 py-1.5 text-xs font-semibold text-pine">
            Surya Komputer
          </span>
          <Guide />
        </div>
      </header>
      <main className="wrap py-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Pesanan #0281
            </h1>
            <span className="rounded-full bg-[#fff2d5] px-2.5 py-0.5 text-xs font-semibold text-[#7a5200]">
              Data contoh
            </span>
          </div>
          <span className="flex items-center gap-2 text-sm font-semibold text-muted">
            <CalendarDays size={17} />
            Serah sebelum Jumat, 8 Jan 2027
          </span>
        </div>
        <section className="banner">
          <div className="relative z-10 max-w-lg">
            <span className="flex items-center gap-2 text-sm font-bold text-[#ffda8b]">
              <PackageOpen size={19} />
              Pembaruan Dealer A · 09.10 WIB
            </span>
            <h2 className="my-3 text-3xl font-extrabold tracking-tight sm:text-4xl">
              Stok laptop habis
            </h2>
            <p className="max-w-md text-sm leading-6 text-[#e0f3e8] sm:text-base">
              Dealer masih memeriksa PO awal. Cek batas biaya pengganti agar
              margin tetap minimal 6%.
            </p>
          </div>
          <div className="art">
            <img src={reza} alt="Reza, maskot Raksa" />
          </div>
        </section>
        <div className="my-5 grid gap-3 sm:grid-cols-3">
          {summary.map(({ Icon, name, value }) => (
            <div
              key={name}
              className="flex items-center gap-4 rounded-2xl border border-line bg-white p-5"
            >
              <Icon className="size-11 shrink-0 rounded-xl bg-[#eef6ef] p-2.5 text-pine" />
              <div>
                <div className="text-sm text-muted">{name}</div>
                <strong className="text-lg lg:text-xl">{money(value)}</strong>
              </div>
            </div>
          ))}
        </div>
        <div className="grid gap-5 md:grid-cols-[1.45fr_1fr]">
          <Calculator />
          <section className="panel">
            <h2 className="min-h-11">
              <Laptop />
              Detail pesanan
            </h2>
            <dl>
              {[
                ["Produk", "Slim 3 · Abu-abu"],
                ["RAM / SSD", "16 GB / 512 GB"],
                ["Office", "Permanen"],
                ["Garansi", "Resmi"],
                ["Sisa tagihan", money(balance)],
              ].map(([key, val]) => (
                <div
                  key={key}
                  className="flex flex-wrap justify-between gap-2 border-b border-line py-3 text-sm last:border-0"
                >
                  <dt className="text-muted">{key}</dt>
                  <dd className="font-bold">{val}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </main>
    </>
  );
}
