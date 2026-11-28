import { ArrowRight, CircleHelp, Star } from "lucide-react";

import type { DailyPuzzle, PuzzleProgress } from "@/entities/puzzle";
import { ResultShareActions } from "@/features/share-result";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/dialog";

export function HelpDialog() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" className="foodle-help" />}>
        <CircleHelp aria-hidden="true" />
        게임 방법
      </DialogTrigger>
      <DialogContent className="foodle-dialog" showCloseButton={false}>
        <DialogTitle className="foodle-dialog-title">게임 방법</DialogTitle>
        <DialogDescription>하루에 한 문제, 최대 세 번 요리할 수 있어요.</DialogDescription>
        <ol className="foodle-help-steps">
          <li>목표 사진을 보고 다섯 종류의 재료를 하나씩 고르세요.</li>
          <li>요리하기를 누르면 내 요리 이미지와 재료별 정답 여부가 나와요.</li>
          <li>맞힌 재료는 그대로 고정돼요. 남은 재료를 바꿔 다시 요리해 보세요.</li>
        </ol>
        <DialogClose render={<Button className="foodle-dialog-button" />}>닫기</DialogClose>
      </DialogContent>
    </Dialog>
  );
}

export function ResultDialog({ puzzle, progress }: { puzzle: DailyPuzzle; progress: PuzzleProgress }) {
  if (!progress.completed) return null;

  const { success, stars, recipe } = progress;
  return (
    <Dialog>
      <DialogTrigger render={<Button className="foodle-submit" size="lg" />}>
        결과 보기 <ArrowRight aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="foodle-dialog" showCloseButton={false}>
        <DialogTitle className="foodle-dialog-title">
          {success ? "오늘의 요리 성공!" : "오늘의 요리 종료"}
        </DialogTitle>
        <DialogDescription>
          {success ? progress.attemptsUsed + "번째 시도에서 레시피를 맞혔어요." : "오늘 정답 레시피를 확인해 보세요."}
        </DialogDescription>
        {stars !== null && (
          <div className="foodle-stars" role="img" aria-label={"별 3개 중 " + stars + "개"}>
            {[1, 2, 3].map((value) => <Star key={value} data-earned={value <= stars} aria-hidden="true" />)}
          </div>
        )}
        {recipe && (
          <section className="foodle-answer" aria-label="정답 레시피">
            <h3>{recipe.title}</h3>
            <dl>
              {recipe.slots.map((slot) => (
                <div key={slot.slotId}>
                  <dt>{slot.slotLabel}</dt>
                  <dd>{slot.optionLabel}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <ResultShareActions puzzle={puzzle} progress={progress} />
        <DialogClose render={<Button className="foodle-dialog-button" />}>닫기</DialogClose>
      </DialogContent>
    </Dialog>
  );
}
