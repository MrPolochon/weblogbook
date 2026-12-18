$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$sizes=@(16,24,32,48,64,128,256)
$frames=foreach($size in $sizes){
 $image=[Drawing.Bitmap]::new($size,$size)
 $g=[Drawing.Graphics]::FromImage($image)
 $g.SmoothingMode='AntiAlias'
 $g.ScaleTransform($size/256.0,$size/256.0)
 $rect=[Drawing.Rectangle]::new(0,0,256,256)
 $bg=[Drawing.Drawing2D.LinearGradientBrush]::new($rect,[Drawing.Color]::FromArgb(14,79,114),[Drawing.Color]::FromArgb(2,14,40),65.0)
 $path=[Drawing.Drawing2D.GraphicsPath]::new()
 $path.AddArc(4,4,96,96,180,90);$path.AddArc(156,4,96,96,270,90);$path.AddArc(156,156,96,96,0,90);$path.AddArc(4,156,96,96,90,90);$path.CloseFigure()
 $g.FillPath($bg,$path)
 $p=[Drawing.Pen]::new([Drawing.Color]::FromArgb(99,237,223),10)
 $p.StartCap='Round';$p.EndCap='Round';$g.DrawArc($p,34,34,188,188,-21,312)
 $g.TranslateTransform(127,129);$g.RotateTransform(39)
 $pts=[Drawing.Point[]]@([Drawing.Point]::new(-10,-61),[Drawing.Point]::new(0,-85),[Drawing.Point]::new(10,-61),[Drawing.Point]::new(12,-25),[Drawing.Point]::new(71,9),[Drawing.Point]::new(71,22),[Drawing.Point]::new(10,9),[Drawing.Point]::new(6,49),[Drawing.Point]::new(27,64),[Drawing.Point]::new(27,73),[Drawing.Point]::new(0,66),[Drawing.Point]::new(-27,73),[Drawing.Point]::new(-27,64),[Drawing.Point]::new(-6,49),[Drawing.Point]::new(-10,9),[Drawing.Point]::new(-71,22),[Drawing.Point]::new(-71,9),[Drawing.Point]::new(-12,-25))
 $g.FillPolygon([Drawing.Brushes]::White,$pts)
 $buf=[IO.MemoryStream]::new()
 $image.Save($buf,[Drawing.Imaging.ImageFormat]::Png)
 [PSCustomObject]@{Size=$size;Data=$buf.ToArray()}
 $buf.Dispose();$image.Dispose();$g.Dispose();$bg.Dispose();$path.Dispose();$p.Dispose()
}
$w=[IO.BinaryWriter]::new([IO.File]::Create((Join-Path $PWD 'IFEFlightMap.ico')))
try{
 $w.Write([uint16]0);$w.Write([uint16]1);$w.Write([uint16]$frames.Count)
 $offset=6+16*$frames.Count
 foreach($frame in $frames){
  $w.Write([byte]($frame.Size%256));$w.Write([byte]($frame.Size%256));$w.Write([uint16]0)
  $w.Write([uint16]1);$w.Write([uint16]32);$w.Write([int]$frame.Data.Length);$w.Write([int]$offset)
  $offset+=$frame.Data.Length
 }
 foreach($frame in $frames){$w.Write([byte[]]$frame.Data)}
} finally {$w.Dispose()}

