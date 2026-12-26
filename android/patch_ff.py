# The converter is a standard Linux build. Android can stop apps that call set_robust_list, which is optional,
# so those calls are replaced with "not supported" (-ENOSYS), an answer the C library already handles.
import struct,sys
src,dst=sys.argv[1:]; b=bytearray(open(src,'rb').read()); n=0
if b[4]==2:
    for p in range(0,len(b)-4,4):
        if b[p:p+4]==b'\x01\x00\x00\xd4':
            for k in range(1,25):
                w,=struct.unpack_from('<I',b,p-4*k)
                if w&0xffe0001f==0xd2800008:
                    if (w>>5)&0xffff==99: b[p:p+4]=struct.pack('<I',0x928004a0); n+=1   # mov x0,#-38
                    break
else:
    i=b.find(b'\x4f\xf4\xa9\x7c')                       # mov.w ip,#338, followed by a call to the C library's syscall helper
    while i>=0:
        for p in range(i+4,i+16,2):
            h,h2=struct.unpack_from('<HH',b,p)
            if h&0xf800==0xf000 and h2&0xc000==0xc000: b[p:p+4]=b'\x6f\xf0\x25\x00'; n+=1; break   # mvn.w r0,#37 = -38
        i=b.find(b'\x4f\xf4\xa9\x7c',i+4)
print(src.split('/')[-1],'calls replaced:',n); assert n; open(dst,'wb').write(b)
